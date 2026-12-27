// Looks for what gets in the way of people who use a keyboard, a screen reader or large letters.
// A machine finds about half of it. docs/accessibility.md says how to check the rest by hand.
const { readFileSync } = require("node:fs");
const source = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
// Everything in WCAG 2.2 at the levels A and AA, and axe's own good habits.
// Two of its rules are off until someone asks for them: how large a button is, and whether its name has the words on it.
const values = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

exports.findBarriers = async (page) => {
  if (!(await page.evaluate(() => "axe" in window))) await page.evaluate(source);
  const violations = await page.evaluate(async (values) => {
    // Something that is still changing colour has no colour to judge yet.
    await Promise.all(document.getAnimations().filter((animation) => animation instanceof CSSTransition).map((animation) => animation.finished.catch(() => undefined)));
    return (await window.axe.run(document, { resultTypes: ["violations"], rules: { "label-content-name-mismatch": { enabled: true }, "target-size": { enabled: true } }, runOnly: { type: "tag", values } })).violations;
  }, values);
  return violations.flatMap(({ help, nodes }) => nodes.map(({ html }) => help + ": " + html.slice(0, 200)));
};
