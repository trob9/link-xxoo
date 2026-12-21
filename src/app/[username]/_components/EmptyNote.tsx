export default function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p
      className="rounded-xl p-8 text-center"
      style={{
        border: "2px dashed var(--pt-ink-muted)",
        color: "var(--pt-ink-muted)",
        fontSize: 15,
      }}
    >
      {children}
    </p>
  );
}
