// Phones only allow live camera access over HTTPS, so `npm run lan` needs a certificate.
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

const ips = Object.values(networkInterfaces()).flat().filter((n) => n?.family === 'IPv4').map((n) => `IP:${n!.address}`);
mkdirSync('config/certs', { recursive: true });
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '825',
  '-keyout', 'config/certs/key.pem', '-out', 'config/certs/cert.pem', '-subj', '/CN=Spinevy',
  '-addext', `subjectAltName=DNS:localhost,${ips.join(',')}`], { stdio: 'ignore' });
chmodSync('config/certs/key.pem', 0o600);
console.log('Certificate written to config/certs. Now run: npm run lan');
