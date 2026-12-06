# EARS acceptance criteria

Every AC uses exactly one pattern, tagged in square brackets after its ID.

| Tag | Pattern | Use for |
|-----|---------|---------|
| `ubiquitous` | The <system> shall <response>. | Always true, no trigger. |
| `state` | While <precondition>, the <system> shall <response>. | Holds for as long as a state lasts. |
| `event` | When <trigger>, the <system> shall <response>. | Reaction to an event or user action. |
| `optional` | Where <feature / configuration is present>, the <system> shall <response>. | Behaviour that exists only with an option (a GitHub token, an LLM key, a flag). |
| `unwanted` | If <unwanted condition>, then the <system> shall <response>. | Errors, failures, invalid or hostile input. |
| `complex` | While <precondition>, when <trigger>, the <system> shall <response>. | State + event combined (keep the clause order: Where → While → When/If). |

## Rules

- **One `shall` per AC.** Two responses → two ACs. No "and/or".
- **Name the system concretely:** "the API", "the PR page", "the Files changed tab", "the MCP server", "the review run". Never "the system" when a narrower name exists.
- **Observable response:** a status code, a rendered element or text, a stored value, a count, an emitted event. Not "handles", "supports", "processes".
- **No vague words:** fast, quickly, user-friendly, intuitive, appropriate, reasonable, robust, efficient, etc. Quantify instead ("within 2 s", "at most 50 items").
- **Negative behaviour** is written as "shall not" and stays atomic.
- **Unwanted behaviour is mandatory:** every `event` AC whose trigger can fail (network, GitHub, LLM, DB, validation) has at least one `unwanted` AC.
- **What, not how:** no component, file, function or library names in an AC. Contract shapes live in Module contracts, and an AC refers to them by ID.
- **Traceable:** every AC ends with `(Sources: IN-NN[, D-NN])`.

## Examples

- **AC-001** [event] When the user opens the Files changed tab, the PR page shall list the changed files grouped by role in the order core, tests, wiring, docs, boilerplate. (Sources: IN-01, IN-03)
- **AC-002** [unwanted] If the smart-diff request fails, then the Files changed tab shall show the files in GitHub order with an inline error notice. (Sources: D-04)
- **AC-003** [optional] Where no GitHub token is configured, the API shall serve the persisted PR files without contacting GitHub. (Sources: IN-05)
- **AC-004** [state] While a review run is in progress, the PR page shall show the run status as "running". (Sources: IN-02)
