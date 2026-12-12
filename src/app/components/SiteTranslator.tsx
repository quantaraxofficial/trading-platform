"use client";

// Runs the site in the language picked in the account menu (lib/i18n), on every page; English costs nothing
import { useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { usePremiumExtras } from "@/lib/access";
import { LANGUAGES, currentLanguage, setLanguage, startTranslator } from "../lib/i18n";
import { registerVoiceCommands } from "../lib/voice/registry";

export default function SiteTranslator() {
  const { user } = useAuth();
  const premium = usePremiumExtras();
  useEffect(() => {
    const lang = currentLanguage();
    if (lang === "en" || !premium || !user?.uid) return;
    return startTranslator(lang, user.uid);
  }, [premium, user?.uid]);
  // voice: "switch the site to Hindi", "English please"
  useEffect(() => {
    if (!premium) return;
    registerVoiceCommands("site-language", LANGUAGES.map(l => ({ id: `site-language-${l.code}-${l.name}`, run: () => setLanguage(l.code) })));
    return () => registerVoiceCommands("site-language", null);
  }, [premium]);
  return null;
}
