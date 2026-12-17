// URL parsers can normalize backslashes and strip control characters.
// eslint-disable-next-line no-control-regex
const unsafeRedirectCharacters = /[\\\u0000-\u001f\u007f]/;

export function authSearch({ redirect }: Record<string, unknown>): { redirect?: string } {
  return typeof redirect === "string" &&
    redirect.startsWith("/") &&
    !redirect.startsWith("//") &&
    !unsafeRedirectCharacters.test(redirect)
    ? { redirect }
    : {};
}
