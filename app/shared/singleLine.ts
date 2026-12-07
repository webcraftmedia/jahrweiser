/**
 * A value that is one line by definition — an event title, a place, a name —
 * as the calendar shows it: every run of whitespace, line breaks included,
 * becomes one space.
 *
 * The web app gets this for free from HTML. A plain-text mail does not: a line
 * break typed into a title by mistake reached the weekly newsletter verbatim
 * and tore the event line apart. In a mail header the same line break is how a
 * header gets forged.
 */
export function singleLine(value: string): string {
  return value.replace(/\s+/g, ' ').trim()
}
