/** First name, lower case, letters only: "riya" for "RIYA  s. Patil". */
export function firstName(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().trim().split(/\s+/)[0]?.replace(/[^a-z]/g, "") ?? "";
}
