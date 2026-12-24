# iLoveMD

Convert PDFs to Markdown, and merge Markdown files into one. Free, in the browser, without an account.

**[ilovemd.app](https://ilovemd.app)**

## Tools

**PDF to Markdown** converts PDFs and pictures of pages with [Marker](https://github.com/datalab-to/marker), including tables, formulas and images. You can convert many files or a whole folder at once.

- *Free mode* runs on a small converter of our own, within hourly and daily limits. It can use your Gemini key to improve the result.
- *Paid mode* uses your own [Datalab](https://www.datalab.to) key. It is faster and has no limits from us.

**Merge Markdown** combines files in the order you choose. The files never leave your browser.

## Run it yourself

You need Node.js 26.

```bash
git clone https://github.com/guy915/ilovemd.git
cd ilovemd
npm install
npm run dev
```

Then open [localhost:3000](http://localhost:3000). Merging and Paid mode work without any settings.

Free mode needs a converter on [Modal](https://modal.com). [modal-deployment](modal-deployment/README.md) explains how to deploy one, and [.env.example](.env.example) lists the two variables that connect the site to it.

## How it is built

- The website: Next.js, React and Tailwind CSS, hosted on Vercel
- The converter: Python on Modal, with Marker, and the Surya OCR model served by vLLM on a GPU

[docs/architecture.md](docs/architecture.md) describes the structure, how a conversion works, and where to change what.

## Checks

```bash
npm run lint
npm run typecheck
npm run test:run
npm run build
```

The converter has its own tests, see [modal-deployment](modal-deployment/README.md#tests).

## License

[MIT](LICENSE). The fonts in `src/app/fonts` have the [SIL Open Font License](src/app/fonts/OFL.txt). The converter installs Marker and the Surya model, which have licenses of their own.

iLoveMD is inspired by iLovePDF and has no connection with it.
