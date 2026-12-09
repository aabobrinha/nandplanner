import { CSSProperties, useEffect, useRef } from "react";

/** Textarea que ocupa o elemento durante a edição. Enter+Ctrl ou Esc encerram. */
export function EditableText({
  value,
  onChange,
  onDone,
  style,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  onDone: () => void;
  style?: CSSProperties;
  placeholder?: string;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      data-interactive
      className="np-edit-text"
      value={value}
      placeholder={placeholder}
      onChange={(e) => onChange(e.target.value)}
      onBlur={onDone}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
          e.preventDefault();
          onDone();
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      style={style}
    />
  );
}
