import { flagUrl } from "../phone/flags";

/** A country's flag, as a small image (a blank box when there is none, so what follows never moves). */
export function Flag({ iso }: { iso: string }) {
  const url = flagUrl(iso);
  return url ? (
    <img className="flag" src={url} alt="" width={24} height={16} />
  ) : (
    <span className="flag flag-empty" />
  );
}
