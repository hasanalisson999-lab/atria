/** Templates re-mount on every navigation, so this gives each page a soft entrance. */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="ui-page-transition flex min-w-0 flex-col gap-8">{children}</div>;
}
