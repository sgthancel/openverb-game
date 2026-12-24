/** The .ov documents are inlined as text by esbuild's text loader. */
declare module "*.ov.txt" {
  const source: string
  export default source
}
