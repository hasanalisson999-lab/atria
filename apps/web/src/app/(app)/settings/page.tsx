import { Suspense } from "react";
import { loadSettingsData } from "@/app/settings-actions";
import { SettingsPageView } from "@/components/settings/settings-modal";
import { SkeletonBlock } from "@/components/states";

export const metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="mx-auto h-[620px] w-full max-w-4xl rounded-2xl" />}>
      <SettingsBody />
    </Suspense>
  );
}

async function SettingsBody() {
  const data = await loadSettingsData();
  return <SettingsPageView initial={data} />;
}
