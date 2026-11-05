import { BrowserApplication } from "@/components/browser-application";

export default function Layout({ children }: { children: React.ReactNode }) {
  return <BrowserApplication>{children}</BrowserApplication>;
}
