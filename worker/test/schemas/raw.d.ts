// Vite `?raw` imports (vendored YAML read as text in tests).
declare module "*?raw" {
  const text: string;
  export default text;
}
