/** Derbyts flaggor för ett bidrag. Egen fil utan serverberoenden, så att formuläret i webbläsaren kan läsa dem. */
export const FLAGS = {
  ok: "Godkänd",
  hat: "Hat, hot eller olämpligt",
  spam: "Spam eller reklam",
  farg: "Fel färger",
  spelare: "Spelares namn eller nummer",
  amne: "Handlar inte om derbyt",
} as const;
export type Flag = keyof typeof FLAGS;
