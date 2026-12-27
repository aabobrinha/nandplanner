// Widget "Assets do jogo": o que existe no projeto agora, separado em Final / Autoral placeholder / Placeholder,
// com foto, nome e onde aparece. A lista vem do projeto (lib/assetList.ts); aqui dá para filtrar, priorizar e trocar o tipo.
import "./AssetList.css";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, Flag, ImageOff } from "lucide-react";
import { useBoard } from "../store/board";
import { ASSET_PRIORITIES, ASSET_TYPES, assetPhoto, assetsOfType, NO_ASSETS, useAssetLists, watchAssetList, withKinds, type AssetEntry, type AssetPriority, type AssetType, type Photo } from "../lib/assetList";
import type { ElementProps } from "../canvas/ElementView";
import type { ElementOf } from "../types";

type AssetsEl = ElementOf<"assetList">;
const NO_PRIORITIES: Record<string, AssetPriority> = {};
const NO_TYPES: AssetType[] = [];
const NO_KINDS: Record<string, AssetType> = {};
const NO_LIST: AssetEntry[] = [];

function patch(id: string, fn: (d: AssetsEl["data"]) => Partial<AssetsEl["data"]>) {
  const st = useBoard.getState();
  const cur = st.elements[id];
  if (cur?.type !== "assetList") return;
  st.updateData(id, fn(cur.data) as never);
}

function setPriority(elId: string, assetId: string, value: AssetPriority | null) {
  patch(elId, (d) => {
    const { [assetId]: _, ...rest } = d.priorities ?? {};
    return { priorities: value ? { ...rest, [assetId]: value } : rest };
  });
}

function setKind(elId: string, assetId: string, value: AssetType) {
  patch(elId, (d) => ({ kinds: { ...d.kinds, [assetId]: value } }));
}

function AssetPhoto({ dir, path, stamp, title }: { dir: string; path: string; stamp: number | undefined; title: string }) {
  const [photo, setPhoto] = useState<Photo | null>(null);
  useEffect(() => {
    let live = true;
    if (stamp === undefined) setPhoto(null);
    else void assetPhoto(dir, path, stamp).then((p) => live && setPhoto(p));
    return () => {
      live = false;
    };
  }, [dir, path, stamp]);
  return (
    <div className="np-as-photo">
      {photo ? <img src={photo.url} alt={title} draggable={false} className={photo.pixelated ? "is-pixel" : ""} /> : <ImageOff size={26} strokeWidth={1.5} aria-label="Sem foto" />}
    </div>
  );
}

/** Lista de opções abaixo do botão que a abriu; um clique fora fecha. */
function Menu({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.parentElement?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", down, true);
    return () => window.removeEventListener("pointerdown", down, true);
  }, [onClose]);
  return (
    <div className="np-as-menu" ref={ref} data-interactive onClick={onClose}>
      {children}
    </div>
  );
}

function PriorityMenu({ value, onPick, onClose }: { value: AssetPriority | undefined; onPick: (v: AssetPriority | null) => void; onClose: () => void }) {
  return (
    <Menu onClose={onClose}>
      {ASSET_PRIORITIES.map((p) => (
        <button key={p.id} className={`is-p${p.id}${value === p.id ? " is-on" : ""}`} onClick={() => onPick(p.id)}>
          <Flag size={14} /> {p.label}
        </button>
      ))}
      <button className={value ? "" : "is-on"} onClick={() => onPick(null)}>
        Sem prioridade
      </button>
    </Menu>
  );
}

function TypeTag({ value, onPick }: { value: AssetType; onPick: (v: AssetType) => void }) {
  const [menu, setMenu] = useState(false);
  return (
    <div className="np-as-kind">
      <button className={`np-as-tag is-${value}`} data-interactive aria-expanded={menu} onClick={() => setMenu((m) => !m)} title="Mudar o tipo">
        <i /> {ASSET_TYPES.find((t) => t.id === value)?.label} <ChevronDown size={13} />
      </button>
      {menu && (
        <Menu onClose={() => setMenu(false)}>
          {ASSET_TYPES.map((t) => (
            <button key={t.id} className={`is-${t.id}${value === t.id ? " is-on" : ""}`} onClick={() => onPick(t.id)}>
              <i /> {t.label}
            </button>
          ))}
        </Menu>
      )}
    </div>
  );
}

function Row({ asset, elId, dir, stamp, priority }: { asset: AssetEntry; elId: string; dir: string; stamp: number | undefined; priority: AssetPriority | undefined }) {
  const [menu, setMenu] = useState(false);
  const label = ASSET_PRIORITIES.find((p) => p.id === priority)?.label;
  return (
    <div className="np-as-row" data-asset-id={asset.id}>
      <AssetPhoto dir={dir} path={asset.photo} stamp={stamp} title={asset.title} />
      <div className="np-as-info">
        <div className="np-as-name">{asset.title}</div>
        <TypeTag value={asset.type} onPick={(v) => setKind(elId, asset.id, v)} />
        <ul className="np-as-places">
          {asset.places.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        {asset.file && <div className="np-as-file" title={asset.file}>{asset.file}</div>}
      </div>
      <div className="np-as-prio">
        <button className={priority ? `np-as-flag is-p${priority}` : "np-as-flag"} data-interactive aria-expanded={menu} onClick={() => setMenu((m) => !m)} title="Prioridade">
          <Flag size={14} /> {label ?? "Prioridade"}
        </button>
        {menu && <PriorityMenu value={priority} onPick={(v) => setPriority(elId, asset.id, v)} onClose={() => setMenu(false)} />}
      </div>
    </div>
  );
}

export const AssetList = memo(function AssetList({ el }: ElementProps<AssetsEl>) {
  useEffect(() => watchAssetList(el.boardId), [el.boardId]);
  const { dir, list, stamps, error, loaded } = useAssetLists((s) => s[el.boardId]) ?? NO_ASSETS;
  const priorities = el.data.priorities ?? NO_PRIORITIES;
  const shown = el.data.types ?? NO_TYPES; // vazio = todos
  const kinds = el.data.kinds ?? NO_KINDS;
  const assets = useMemo(() => withKinds(list?.assets ?? NO_LIST, kinds), [list, kinds]);
  const toggle = (t: AssetType) =>
    patch(el.id, (d) => {
      const cur = d.types ?? [];
      const next = cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t];
      return { types: next.length === ASSET_TYPES.length ? [] : next };
    });

  return (
    <div className="np-widget np-as">
      <div className="np-widget-header np-as-header">
        <span className="np-widget-title">{el.data.title || "Assets do jogo"}</span>
        {list?.project && <span className="np-as-project">{list.project}</span>}
        {assets.length > 0 && (
          <div className="np-as-filters" data-interactive>
            <button className={shown.length ? "" : "is-on"} aria-pressed={!shown.length} onClick={() => patch(el.id, () => ({ types: [] }))}>
              Todos <b>{assets.length}</b>
            </button>
            {ASSET_TYPES.map((t) => (
              <button key={t.id} className={`is-${t.id}${shown.includes(t.id) ? " is-on" : ""}`} aria-pressed={shown.includes(t.id)} onClick={() => toggle(t.id)}>
                <i /> {t.label} <b>{assets.filter((a) => a.type === t.id).length}</b>
              </button>
            ))}
          </div>
        )}
      </div>
      {error && <div className="np-as-error">{error}</div>}
      {dir && assets.length > 0 ? (
        <div className="np-as-list" data-scroll>
          {ASSET_TYPES.filter((t) => !shown.length || shown.includes(t.id)).map((t) => {
            const items = assetsOfType(assets, t.id, priorities);
            return (
              <section key={t.id} className={`np-as-group is-${t.id}`}>
                <h3>
                  {t.label} <span>{items.length}</span>
                </h3>
                {items.length > 0 ? (
                  <div className="np-as-grid">
                    {items.map((a) => (
                      <Row key={a.id} asset={a} elId={el.id} dir={dir} stamp={stamps[a.photo]} priority={priorities[a.id]} />
                    ))}
                  </div>
                ) : (
                  <p className="np-as-none">Nenhum asset deste tipo.</p>
                )}
              </section>
            );
          })}
        </div>
      ) : (
        loaded && !error && (
          <div className="np-as-empty">
            Nenhuma lista encontrada. Ligue este quadro à <b>pasta para IA</b> do projeto. A lista é lida de <code>para-o-quadro/assets.json</code>.
          </div>
        )
      )}
    </div>
  );
});
