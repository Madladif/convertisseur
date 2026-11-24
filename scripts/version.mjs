// Numéros de version « majeur.mineur.correctif » : lecture, comparaison, incrément.
// Partagé par bump-version.mjs et place-exe.mjs.

/** « 1.2.3 » → [1, 2, 3]. */
export const parseVersion = (v) => String(v).match(/(\d+)\.(\d+)\.(\d+)/).slice(1).map(Number);

/** Comparaison pour Array.sort : ordre croissant des versions. */
export const compareVersions = (a, b) => {
  const x = parseVersion(a), y = parseVersion(b);
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

/** Version suivante : kind = 'patch' (défaut), 'minor' ou 'major'. */
export function nextVersion(version, kind = 'patch') {
  const [a, b, c] = parseVersion(version);
  if (kind === 'major') return `${a + 1}.0.0`;
  if (kind === 'minor') return `${a}.${b + 1}.0`;
  if (kind === 'patch') return `${a}.${b}.${c + 1}`;
  throw new Error(`Argument inconnu « ${kind} » : attendu patch, minor ou major.`);
}
