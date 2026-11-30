import { redirect } from "next/navigation";

import { CreateGroupForm } from "@/components/groups/CreateGroupForm";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function NewGroupPage() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login?next=/dashboard/groups/new");
  }

  return <CreateGroupForm />;
}
