export default function ComingSoon({ title, blurb }: { title: string; blurb: string }) {
  return (
    <div className="max-w-xl">
      <h1 className="text-3xl font-black tracking-tight">{title}</h1>
      <p className="mt-3 text-muted">{blurb}</p>
    </div>
  );
}
