import { Suspense } from "react";
import { AdPanelProvider } from "@/components/ad/ad-panel";
import { SettingsModalProvider } from "@/components/settings/settings-modal";
import { GlobalSearch } from "@/components/shell/global-search";
import { NavigationProgress } from "@/components/shell/navigation-progress";
import { Sidebar } from "@/components/shell/sidebar";
import { Topbar } from "@/components/shell/topbar";
import { WorkspaceProvider } from "@/components/shell/workspace";
import { getWorkspace } from "@/lib/server/workspace";

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    <SettingsModalProvider>
      <WorkspaceProvider workspace={getWorkspace()}>
      <AdPanelProvider>
        <Suspense fallback={null}>
          <NavigationProgress />
        </Suspense>
        <Suspense fallback={null}>
          <GlobalSearch />
        </Suspense>
        <div className="ui-app-shell flex min-h-dvh w-full overflow-x-clip">
          <Sidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-x-clip">
            <Topbar />
            <main className="ui-main flex w-full flex-1 flex-col gap-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">{children}</main>
          </div>
        </div>
      </AdPanelProvider>
      </WorkspaceProvider>
    </SettingsModalProvider>
  );
}
