/**
 * URL of a file under `public/`, given its path relative to that folder.
 *
 * The app is not always served from the domain root: a GitHub Pages build
 * lives under `/<repo>/`. `BASE_URL` is Vite's `base` and always ends in `/`,
 * so a hard-coded leading `/` would point past the app to the host's root.
 *
 * A path stored with a leading `/` (the quiz and test items' pictures, as the
 * question bank import writes them) is read as relative to `public/` all the
 * same. A full URL (`https:`, `data:`, `blob:`) comes back unchanged.
 */
export const publicAsset = (path: string): string =>
  /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(path) ? path : `${import.meta.env.BASE_URL}${path.replace(/^\/+/, '')}`;
