// Isola falhas de renderização: um erro numa parte (ex.: setas, um widget) não
// derruba o app inteiro (tela branca). Mostra um aviso e tenta de novo.
import { Component, ReactNode } from "react";

interface Props {
  name: string;
  children: ReactNode;
  /** Sem UI de erro (para camadas dentro do canvas). */
  silent?: boolean;
}

export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error) {
    console.error(`[${this.props.name}]`, error);
    // tenta renderizar de novo depois (o estado pode ter se corrigido)
    window.setTimeout(() => this.setState({ error: null }), 1500);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.props.silent) return null;
    return (
      <div style={{ position: "absolute", inset: 0, display: "grid", placeItems: "center", zIndex: 50 }}>
        <div className="np-modal" style={{ maxWidth: 420, padding: 20 }}>
          <b>Algo deu errado em {this.props.name}.</b>
          <p style={{ color: "var(--text-2)", fontSize: 13 }}>{String(this.state.error.message)}</p>
          <button className="np-btn primary" onClick={() => this.setState({ error: null })}>
            Tentar de novo
          </button>
        </div>
      </div>
    );
  }
}
