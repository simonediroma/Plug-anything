// docs/site/*.md are bundled as text (wrangler.toml [[rules]]).
declare module "*.md" {
  const text: string;
  export default text;
}
