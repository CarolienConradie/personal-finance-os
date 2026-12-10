// pdfjs-dist ships no types for its worker entry point. It is imported only so the
// bundler packages it alongside pdf.mjs; see extractPdfText in lib/finance/payslip-parser.
declare module "pdfjs-dist/legacy/build/pdf.worker.mjs" {
  export const WorkerMessageHandler: unknown;
}
