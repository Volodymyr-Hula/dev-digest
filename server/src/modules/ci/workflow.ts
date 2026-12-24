import { CiTrigger, type CiPostAs } from '@devdigest/shared';
import {
  ACTION_CHECKOUT,
  ACTION_SETUP_NODE,
  ACTION_UPLOAD_ARTIFACT,
  DEVDIGEST_RESULT_ENV_PATH,
  MODEL_KEY_SECRET,
  RUNNER_PATH,
  UPLOAD_STEP_NAME,
  artifactName,
  jobId,
  jobName,
  manifestPath,
} from './constants.js';

export interface WorkflowAgent {
  slug: string;
  triggers: CiTrigger[];
  postAs: CiPostAs;
}

const uses = (a: { ref: string; version: string }): string => `${a.ref} # ${a.version}`;

/**
 * The one workflow of a target repository, a job per installed agent. Text by
 * template, so the pinned SHAs keep their version comments; only slugs, enum
 * values and the escaped branch name are inserted (NFR-10).
 *
 * `branches` keeps the check honest: without it a PR could earn a green check on
 * a base without DevDigest files and keep it after moving to the default branch.
 * A job-level `if` would not do, because a skipped check counts as success.
 */
export function buildWorkflow(agents: readonly WorkflowAgent[], defaultBranch: string): string {
  const jobs = [...agents].sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  // Events are shared: a per-job filter would leave a skipped check, which counts as success.
  const types = CiTrigger.options.filter((t) => jobs.some((a) => a.triggers.includes(t)));
  return `name: DevDigest review
on:
  pull_request:
    branches: [${branchPattern(defaultBranch)}]
    types: [${types.join(', ')}]
permissions: {}
jobs:
${jobs.map(job).join('')}`;
}

/** A branch filter is a glob: escape its special characters, then quote for YAML. */
const branchPattern = (branch: string): string =>
  JSON.stringify(branch.replace(/[\\*?+[\]!]/g, '\\$&'));

function job({ slug, postAs }: WorkflowAgent): string {
  return `  ${jobId(slug)}:
    name: ${jobName(slug)}
    if: github.event.pull_request.head.repo.full_name == github.repository
    runs-on: ubuntu-latest
    timeout-minutes: 20
    permissions:
      contents: read
      pull-requests: ${postAs === 'none' ? 'read' : 'write'}
    steps:
      - name: Check out the base commit
        uses: ${uses(ACTION_CHECKOUT)}
        with:
          ref: \${{ github.event.pull_request.base.sha }}
          persist-credentials: false
      - name: Check the setup
        id: setup
        run: |
          if [ -f ${manifestPath(slug)} ] && [ -f ${RUNNER_PATH} ]; then
            echo "ready=true" >> "$GITHUB_OUTPUT"
          else
            echo "::notice::DevDigest is not on the base branch yet. The review starts after the setup PR is merged."
            echo "ready=false" >> "$GITHUB_OUTPUT"
          fi
      - name: Set up Node
        if: steps.setup.outputs.ready == 'true'
        uses: ${uses(ACTION_SETUP_NODE)}
        with:
          node-version: 22
          package-manager-cache: false
      - name: Run the DevDigest review
        if: steps.setup.outputs.ready == 'true'
        run: node ${RUNNER_PATH}
        env:
          DEVDIGEST_AGENT_SLUG: "${slug}"
          DEVDIGEST_POST_AS: "${postAs}"
          DEVDIGEST_HEAD_SHA: \${{ github.event.pull_request.head.sha }}
          DEVDIGEST_RESULT_PATH: ${DEVDIGEST_RESULT_ENV_PATH}
          PR_NUMBER: \${{ github.event.pull_request.number }}
          GITHUB_TOKEN: \${{ github.token }}
          ${MODEL_KEY_SECRET}: \${{ secrets.${MODEL_KEY_SECRET} }}
      - name: ${UPLOAD_STEP_NAME}
        if: always() && steps.setup.outputs.ready == 'true'
        uses: ${uses(ACTION_UPLOAD_ARTIFACT)}
        with:
          name: ${artifactName(slug, '${{ github.run_attempt }}')}
          path: ${DEVDIGEST_RESULT_ENV_PATH}
          if-no-files-found: ignore
          retention-days: 30
`;
}
