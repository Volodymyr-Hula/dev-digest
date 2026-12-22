/** Split a repo path into its folder (with the trailing slash) and file name. */
export function splitPath(path: string): { dir: string; name: string } {
  const i = path.lastIndexOf("/") + 1;
  return { dir: path.slice(0, i), name: path.slice(i) };
}
