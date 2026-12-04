/**
 * The flag of each country, as the image file `country-flag-icons` ships (MIT). Real images, not the flag emoji:
 * Windows does not draw those (it shows two letters), and Peru's staff use Windows. Each file is emitted on its
 * own (`?no-inline`, never folded into the script), so only the flag being shown is ever downloaded.
 */
const files = import.meta.glob(
  "../../../../../node_modules/country-flag-icons/3x2/*.svg",
  { query: "?no-inline", import: "default", eager: true },
) as Record<string, string>;

const urls = new Map<string, string>();
for (const [path, url] of Object.entries(files)) {
  const iso = /\/([A-Z]{2})\.svg$/.exec(path)?.[1];
  if (iso) urls.set(iso, url);
}

/** The address of a country's flag, or undefined when there is none. */
export const flagUrl = (iso: string): string | undefined => urls.get(iso);
