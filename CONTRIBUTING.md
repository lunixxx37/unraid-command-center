# Contributing to Unraid Command Center

Thanks for helping! Bug reports, ideas, translations, documentation and code are all welcome.

## Ways to contribute

- **Report a bug:** [open an issue](https://github.com/lunixxx37/unraid-command-center/issues/new/choose) using the bug template. Include your Unraid version, the image tag and relevant container logs (with private data removed).
- **Suggest a feature:** start a thread in [Discussions › Ideas](https://github.com/lunixxx37/unraid-command-center/discussions/categories/ideas) or open a feature request.
- **Ask a question:** use [Discussions › Q&A](https://github.com/lunixxx37/unraid-command-center/discussions/categories/q-a) rather than issues.
- **Improve documentation:** typos, clearer steps, screenshots — small pull requests are great.
- **Translate:** see [docs/development.md › Translations](docs/development.md#translations).
- **Test pre-releases:** run an `edge` or `0.x` image and report what works on your hardware (CPU/GPU vendor, controllers, number of disks, VMs).

## Development setup

See [docs/development.md](docs/development.md). In short:

```bash
cd server && npm ci && npm test
cd ../web && npm ci && CC_DEV_TARGET=http://<server-ip>:8765 npm run dev
```

## Pull requests

1. Fork the repository and create a branch from `main` (`fix/…`, `feat/…`, `docs/…`).
2. Keep changes focused; one topic per pull request.
3. Follow the existing style: TypeScript strict mode, small modules, English comments where they help.
4. Follow the [design system](docs/design/design-system.md) for UI work: use the existing components and tokens, no hex colours, sizes in rem, never display invented values.
5. Wrap all user-facing text with `t()` (frontend) or `L()` (backend) and add the German translation if you can (otherwise leave it out; it falls back to English).
6. Run the checks before pushing:
   ```bash
   (cd server && npm run typecheck && npm test && npm run build)
   (cd web && npm run typecheck && npm run build)
   node scripts/check.mjs
   ```
7. Fill in the pull request template, including how you tested and screenshots for UI changes.

### Security-sensitive changes

Changes to authentication, the container permission model, mounted host paths, the Docker socket proxy permissions or anything that writes to the host need a clear justification in the pull request. The project's rule is: read-only by default, least privilege, no automatic changes to the server.

## Commit messages

Short imperative summary line (`Add NVMe wear indicator`, `Fix parity ETA for paused checks`), optional body explaining why.

## Code of Conduct

This project follows the [Contributor Covenant](CODE_OF_CONDUCT.md). By participating you agree to uphold it.

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
