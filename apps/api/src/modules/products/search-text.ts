const MOST_WORDS = 6;

/** The words to look for. Plural endings are left out, so that "vases" also finds a vase. */
export function toSearchWords(text: string) {
  return [...new Set(splitWords(text).map(toSingular))].slice(0, MOST_WORDS);
}

/** Swaps every word the shop doesn't use for the closest one it does. Null when there is nothing to swap. */
export function correctSpelling(text: string, knownWords: string[], isTyping = false) {
  const words = splitWords(text).slice(0, MOST_WORDS);
  const corrected = words.map((word, index) => {
    const singular = toSingular(word);
    const isUnfinished = isTyping && index === words.length - 1;

    if (knownWords.some((known) => known.includes(singular))) {
      return word;
    }

    const closest = findClosest(singular, knownWords, isUnfinished);

    // The word as typed comes second: the last letter of "vaes" is a slip, not a plural.
    return closest ? closest + word.slice(singular.length) : findClosest(word, knownWords, isUnfinished) ?? word;
  });

  return corrected.some((word, index) => word !== words[index]) ? corrected.join(" ") : null;
}

/** Every word in these texts once, the most common first. */
export function listWords(texts: string[]) {
  const counts = new Map<string, number>();

  for (const word of texts.flatMap(splitWords).map(toSingular)) {
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }

  return [...counts].sort((a, b) => b[1] - a[1]).map(([word]) => word);
}

type Searched = { title: string; tags: string[]; category: { name: string }; store: { name: string } };

/** Higher is better. A word in the title counts most, and a word found only in the description counts least. */
export function rateMatch(words: string[], { category, store, tags, title }: Searched) {
  const titleWords = splitWords(title);
  const names = splitWords([...tags, category.name, store.name].join(" "));

  return words.reduce((total, word) => {
    if (titleWords.some((other) => toSingular(other) === word)) {
      return total + 10;
    }

    if (titleWords.some((other) => other.startsWith(word))) {
      return total + 8;
    }

    return total + (names.some((other) => other.startsWith(word)) ? 4 : 1);
  }, 0);
}

function splitWords(text: string) {
  return text.toLowerCase().replace(/['’]/g, "").match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

function toSingular(word: string) {
  return word.length < 4 ? word : word.replace(/(ss|sh|ch|x)es$/, "$1").replace(/([^s])s$/, "$1");
}

function findClosest(word: string, knownWords: string[], isUnfinished: boolean) {
  // Short words have too many neighbours to guess from.
  let mostMistakes = word.length < 4 ? 0 : word.length < 8 ? 1 : 2;
  let closest: string | undefined;

  for (const known of knownWords) {
    // "case" is more likely to be a case than a vase.
    if (word.length < 6 && known[0] !== word[0]) {
      continue;
    }

    const mistakes = Math.min(
      countMistakes(word, known),
      // Someone who has typed "notbo" may be on the way to "notebook".
      ...(isUnfinished ? [0, 1].map((extra) => countMistakes(word, known.slice(0, word.length + extra))) : [])
    );

    if (mistakes <= mostMistakes) {
      closest = known;
      mostMistakes = mistakes - 1;
    }
  }

  return closest;
}

/** How many letters to add, drop, change or swap with their neighbour to turn one word into the other. */
function countMistakes(from: string, to: string) {
  if (Math.abs(from.length - to.length) > 2) {
    return Infinity;
  }

  let beforeLast: number[] = [];
  let last = Array.from({ length: to.length + 1 }, (_, index) => index);

  for (let i = 1; i <= from.length; i += 1) {
    const row = [i];

    for (let j = 1; j <= to.length; j += 1) {
      const isSame = from[i - 1] === to[j - 1];
      const isSwap = i > 1 && j > 1 && from[i - 1] === to[j - 2] && from[i - 2] === to[j - 1];

      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (isSame ? 0 : 1), isSwap ? beforeLast[j - 2] + 1 : Infinity);
    }

    [beforeLast, last] = [last, row];
  }

  return last[to.length];
}
