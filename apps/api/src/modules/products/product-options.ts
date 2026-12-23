/** "Colour: Blue, Size: 42" */
export function describeOption(optionNames: string[], optionValues: string[]) {
  return optionNames.map((name, index) => `${name}: ${optionValues[index]}`).join(", ");
}
