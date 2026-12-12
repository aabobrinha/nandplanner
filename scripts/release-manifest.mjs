export function makeManifest({ version, filename, signature, notes = "", date = new Date().toISOString() }) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("A release estável precisa de uma versão x.y.z.");
  if (!filename.endsWith("-setup.exe") || filename.includes("/") || filename.includes("\\")) throw new Error("Instalador NSIS inválido.");
  if (!signature || !/^[A-Za-z0-9+/=]+$/.test(signature.trim())) throw new Error("Assinatura ausente ou inválida.");
  return {
    version, notes, pub_date: date,
    platforms: { "windows-x86_64": {
      signature: signature.trim(),
      url: `https://github.com/aabobrinha/nandplanner/releases/download/v${version}/${encodeURIComponent(filename)}`,
    } },
  };
}
