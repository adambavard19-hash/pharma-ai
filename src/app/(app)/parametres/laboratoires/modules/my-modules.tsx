"use client";

import { saveMyAdviceModulesAction } from "@/server/actions/advice-modules";
import { ModulePicker, type PickableModule } from "@/components/advice/module-picker";

export function MyModules({ initial, counts, modules }: { initial: string[]; counts: Record<string, number>; modules: PickableModule[] }) {
  return <ModulePicker modules={modules} initial={initial} counts={counts} onSave={(codes) => saveMyAdviceModulesAction({ modules: codes })} />;
}
