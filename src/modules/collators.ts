/*
 * Text comparers made once. `a.localeCompare(b, locale, options)` builds a new one on every call:
 * sorting a deputy's 2 300 votes that way took over 50 ms, against 2 ms with these.
 */

/** "9" before "10": vote and other numeric ids. */
export const compareNumeric = new Intl.Collator("en", { numeric: true }).compare;
/** Portuguese alphabetical order ("Évora" with the E's). */
export const comparePortuguese = new Intl.Collator("pt").compare;
