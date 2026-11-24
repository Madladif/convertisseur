// Rendu Markdown → HTML. « marked » est un module ESM : chargé par import dynamique depuis le code CommonJS.
export async function renderMarkdown(source: string): Promise<string> {
  const { marked } = await import('marked');
  return marked.parse(source, { async: false, gfm: true }) as string;
}
