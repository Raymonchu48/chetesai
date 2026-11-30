// Financial alerts and payments are local-only. This layout renders no
// economic background polling or renewal actions.
export default function PaymentsLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
