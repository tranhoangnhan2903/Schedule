The original Antigravity Kit archive included root-level `package.json` and
`package-lock.json` files that describe the kit package itself.

In this merged workspace, the runnable app lives in `web/`. Keeping those
root-level Node package files caused Next.js to treat the workspace root as a
package boundary and led to incorrect module resolution during `npm run dev`.

The original files were preserved under:

- `package.antigravity-kit.json`
- `package-lock.antigravity-kit.json`
