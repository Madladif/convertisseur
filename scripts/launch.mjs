// Lance Electron. Certains éditeurs (VS Code) définissent ELECTRON_RUN_AS_NODE, ce qui empêche
// Electron d'ouvrir une fenêtre : on retire cette variable avant de démarrer.
// Utilisation : node scripts/launch.mjs [dossier]   (par défaut : le dossier courant)
import { spawn } from 'node:child_process';
import electron from 'electron';

const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;

spawn(electron, [process.argv[2] ?? '.'], { stdio: 'inherit', env }).on('exit', (code) => process.exit(code ?? 0));
