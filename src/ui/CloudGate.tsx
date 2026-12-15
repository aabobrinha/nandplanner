import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import type { Session } from "@supabase/supabase-js";
import { isSmoke, supabase, supabaseKey, supabaseUrl } from "../lib/supabase";
import { useCloud, waitForCloudWrites, retryCloudWrites } from "../store/cloud";
import { BrandSymbol } from "./BrandSymbol";
import { chooseLocal, localMode, startLocal } from "../lib/mode";
import "./CloudGate.css";

export function CloudGate({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(isSmoke);
  const [user, setUser] = useState<string | null>(isSmoke ? "smoke" : null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [signup, setSignup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [legacyCount, setLegacyCount] = useState(0);
  const [needsImport, setNeedsImport] = useState(false);
  const [started, setStarted] = useState(false);
  const pending = useCloud((s) => s.pending);
  const mountedUser = useRef<string | null>(null);
  const showApp = ready && !!user && !needsImport;
  useEffect(() => { if (showApp) setStarted(true); }, [showApp]);

  useEffect(() => {
    if (isSmoke) { setReady(true); return; }
    if (localMode) {
      // sem conta: liga o banco deste computador e abre o app direto
      startLocal().then(() => { setUser("local"); setReady(true); }).catch((e) => { setError(String(e)); setReady(true); });
      return;
    }
    if (!supabase) { setReady(true); return; }
    let active = true;
    let chain = Promise.resolve();
    const apply = (session: Session | null) => {
      chain = chain.then(async () => {
        if (!active) return;
        if (!session && mountedUser.current) {
          setError("Sua sessão terminou. Entre novamente para continuar salvando.");
          setUser(null);
          await invoke("cloud_session", { url: supabaseUrl, key: supabaseKey, token: null });
          return;
        }
        if (session) {
          if (mountedUser.current && mountedUser.current !== session.user.id) {
            throw new Error("Reabra o app para trocar de conta com segurança.");
          }
          await invoke("cloud_session", { url: supabaseUrl, key: supabaseKey, token: session.access_token });
          if (!active) return;
          useCloud.setState({ email: session.user.email ?? "" });
          if (!mountedUser.current) {
            const [count, boards] = await Promise.all([
              invoke<number>("legacy_count"),
              invoke<unknown[]>("db_list", { table: "boards", parent: null }),
            ]);
            if (!active) return;
            setLegacyCount(count);
            setNeedsImport(count > 0 && boards.length === 0);
          }
          mountedUser.current = session.user.id;
          setUser(session.user.id);
          setPassword("");
          void retryCloudWrites();
          setError(null);
        }
        setReady(true);
      }).catch((e) => { if (active) { setError(String(e)); setReady(true); } });
    };
    // O callback não aguarda chamadas Auth; isso evita bloquear a renovação da sessão.
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => { queueMicrotask(() => apply(session)); });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setBusy(true); setError(null); setMessage("");
    try {
      const { data, error } = signup
        ? await supabase.auth.signUp({ email: email.trim(), password })
        : await supabase.auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw error;
      if (signup && !data.session) {
        setMessage("Confirme seu e-mail pelo link recebido. Depois, entre aqui com sua senha.");
        setSignup(false);
      }
    } catch (e) { setError(authMessage(e)); }
    finally { setBusy(false); }
  };
  const useLocal = async () => {
    setBusy(true); setError(null);
    try {
      await startLocal();
      chooseLocal();
      // recarrega para o app iniciar já no modo local (sem sessão da nuvem, sem sincronização)
      window.location.reload();
    } catch (e) { setError(String(e)); setBusy(false); }
  };
  const migrate = async () => {
    setBusy(true); setError(null);
    try { await invoke("legacy_import"); setNeedsImport(false); }
    catch (e) { setError(String(e)); }
    finally { setBusy(false); }
  };

  // Uma sessão expirada cobre o app sem desmontar rascunhos ainda não enviados.
  return <>
    {(started || showApp) && <div style={{ display: showApp ? "contents" : "none" }}>{children}</div>}
    {!showApp && <div className="cloud-gate"><div className="cloud-card">
    <BrandSymbol size={40} />
    <h1>nandplanner</h1>
    {localMode ? <p>Abrindo seus quadros…</p> : !supabase && !isSmoke ? <>
      <h2>Configure a conexão</h2>
      <p>Preencha VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no arquivo .env.local e reinicie o app.</p>
      <p>Use somente a chave publicável. As tabelas e as regras de acesso estão na migração em supabase/migrations.</p>
      <LocalChoice busy={busy} onPick={useLocal} />
    </> : !ready ? <p>Conectando à sua conta…</p> : needsImport ? <>
      <h2>Seus quadros na nuvem</h2>
      <p>Encontramos {legacyCount} registros no banco deste computador. Você pode importá-los para sua conta, junto com as imagens e os sons.</p>
      <p>O banco original será preservado. A importação só é permitida em uma conta vazia.</p>
      <button className="np-btn primary" disabled={busy} onClick={() => void migrate()}>{busy ? "Importando… Aguarde" : "Importar meus dados"}</button>
      <button className="np-btn" disabled={busy} onClick={() => setNeedsImport(false)}>Começar com novos quadros</button>
    </> : <>
      <h2>{signup ? "Crie sua conta" : "Entre na sua conta"}</h2>
      <p>Use a mesma conta em cada dispositivo para acessar seus quadros. É preciso estar conectado à internet.</p>
      {pending > 0 && <p>Há alterações neste app aguardando envio. Entre novamente na mesma conta para salvá-las.</p>}
      <form onSubmit={submit} onKeyDown={(e) => e.stopPropagation()}>
        <label className="np-field">E-mail<input type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="np-field">Senha<input type="password" autoComplete={signup ? "new-password" : "current-password"} minLength={6} required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        <button className="np-btn primary" disabled={busy}>{busy ? "Aguarde…" : signup ? "Criar conta" : "Entrar"}</button>
      </form>
      <button className="cloud-switch" disabled={busy} onClick={() => { setSignup(!signup); setError(null); }}>{signup ? "Já tenho uma conta" : "Criar uma conta"}</button>
      <LocalChoice busy={busy} onPick={useLocal} />
    </>}
    {error && <p className="cloud-error" role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
  </div></div>}
  </>;
}

function LocalChoice({ busy, onPick }: { busy: boolean; onPick: () => void }) {
  return <div className="cloud-local">
    <div className="cloud-or"><span>ou</span></div>
    <button className="np-btn" disabled={busy} onClick={onPick}>Usar apenas localmente</button>
    <small>Não necessita de conta. Os dados ficam salvos só neste computador.</small>
  </div>;
}

function authMessage(e: unknown) {
  const message = e instanceof Error ? e.message : String(e);
  if (message.includes("Invalid login credentials")) return "E-mail ou senha incorretos.";
  if (message.includes("Email not confirmed")) return "Confirme seu e-mail antes de entrar.";
  if (message.includes("rate limit")) return "Muitas tentativas. Aguarde alguns minutos e tente novamente.";
  if (message.includes("Failed to fetch")) return "Não foi possível conectar. Verifique sua internet.";
  return message;
}

export async function signOutCloud() {
  await waitForCloudWrites();
  const { error } = await supabase!.auth.signOut({ scope: "local" });
  if (error) throw error;
  await invoke("cloud_session", { url: supabaseUrl, key: supabaseKey, token: null });
  window.location.reload();
}
