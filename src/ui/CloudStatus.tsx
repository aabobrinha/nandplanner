import { useCloud, retryCloudWrites } from "../store/cloud";
import { localMode } from "../lib/mode";
import "./CloudGate.css";

export function CloudStatus() {
  const pending = useCloud((s) => s.pending);
  const error = useCloud((s) => s.error);
  const connected = useCloud((s) => s.connected);
  if (localMode) {
    // sem nuvem: só avisa se gravar no computador falhar
    if (!error) return null;
    return <div className="cloud-status is-error" role="status">
      <span>Não foi possível salvar: {error}</span>
      <button className="np-btn" onClick={() => void retryCloudWrites()}>Tentar novamente</button>
    </div>;
  }
  if (!error && connected && !pending) return null;
  return <div className={`cloud-status${error || !connected ? " is-error" : ""}`} role="status">
    <span>{!connected ? "Sem internet. Mantenha o app aberto para salvar suas alterações." : error ? `Não foi possível sincronizar: ${error}` : `Salvando na nuvem… (${pending})`}</span>
    {(error || !connected) && <button className="np-btn" onClick={() => void retryCloudWrites()}>Tentar novamente</button>}
  </div>;
}
