import { useState, useEffect, useCallback, lazy, Suspense } from "react";
import { motion, AnimatePresence } from "framer-motion";
import WelcomeScreen from "@/components/starnet/welcome-screen";
import BrowserChrome from "@/components/starnet/browser-chrome";
import StarField from "@/components/starnet/star-field";
import { liquidIdentity, flowEconomy, logger, initializeStarNet } from "@/lib/starnet/core";
import type { LiquidIdentityData, FlowTransaction } from "@/lib/starnet/core";
import { toast } from "sonner";

// Route-level code splitting: BrowserContent and AppStore each pull in
// large feature trees (search engine, value engine, payments UI…). Keep
// the welcome path tiny by deferring those bundles until the user has
// an identity and actually navigates / opens the store.
const BrowserContent = lazy(() => import("@/components/starnet/browser-content"));
const AppStore = lazy(() => import("@/components/starnet/app-store"));

/** Subtle full-bleed loader shown while a lazy bundle is being fetched. */
function LazyFallback({ label }: { label: string }) {
  return (
    <div
      className="flex items-center justify-center min-h-[60vh] text-purple-200/70 text-sm"
      role="status"
      aria-live="polite"
    >
      <div className="flex items-center gap-3">
        <span className="inline-block h-2 w-2 rounded-full bg-purple-400 animate-pulse" />
        <span>{label}</span>
      </div>
    </div>
  );
}

type AppView = "welcome" | "app";

export default function Home() {
  const [currentView, setCurrentView] = useState<AppView>("welcome");
  const [identity, setIdentity] = useState<LiquidIdentityData | null>(null);
  const [transactions, setTransactions] = useState<FlowTransaction[]>([]);
  const [isCreating, setIsCreating] = useState(false);
  const [isAppStoreOpen, setIsAppStoreOpen] = useState(false);
  const [currentUrl, setCurrentUrl] = useState<string>("sgn://home");

  useEffect(() => {
    const initializeIdentity = async () => {
      try {
        const exists = await liquidIdentity.exists();
        if (exists) {
          const existingIdentity = await liquidIdentity.load();
          try {
            await initializeStarNet(existingIdentity.id);
          } catch (e) {
            logger.log("WARN", "Home", "Re-init flow ledger failed", e);
          }
          setIdentity(existingIdentity);
          setCurrentView("app");
          logger.log("INFO", "Home", "Existing identity loaded", { id: existingIdentity.id });
        }
      } catch (error) {
        logger.log("WARN", "Home", "Failed to load existing identity", error);
      }
    };

    initializeIdentity();
  }, []);

  const refreshTransactions = useCallback(async (id: string) => {
    try {
      const txs = await flowEconomy.getTransactions(id);
      setTransactions(txs);
    } catch (error) {
      logger.log("WARN", "Home", "Failed to load transactions", error);
    }
  }, []);

  useEffect(() => {
    if (!identity) return;
    refreshTransactions(identity.id);
    const interval = setInterval(() => refreshTransactions(identity.id), 3000);
    return () => clearInterval(interval);
  }, [identity, refreshTransactions]);

  const handleCreateIdentity = async (password: string) => {
    setIsCreating(true);
    try {
      const newIdentity = await liquidIdentity.generate();
      await liquidIdentity.save(password);
      try {
        await initializeStarNet(newIdentity.id);
      } catch (e) {
        logger.log("WARN", "Home", "Failed to grant genesis flow", e);
      }
      setIdentity(newIdentity);
      setCurrentView("app");
      setCurrentUrl("sgn://home");
      toast.success("تم إنشاء الهوية بنجاح", {
        description: `معرف الهوية: ${newIdentity.id.substring(0, 16)}...`,
      });
      logger.log("INFO", "Home", "New identity created", { id: newIdentity.id });
    } catch (error) {
      toast.error("فشل إنشاء الهوية", {
        description: error instanceof Error ? error.message : "خطأ غير معروف",
      });
      logger.log("ERROR", "Home", "Failed to create identity", error);
    } finally {
      setIsCreating(false);
    }
  };

  const handleNavigate = useCallback((url: string) => {
    setCurrentUrl(url);
  }, []);

  const handleOpenAppStore = useCallback(() => {
    setIsAppStoreOpen(true);
  }, []);

  return (
    <div className="min-h-screen bg-[#0d0d1a] relative overflow-hidden">
      <StarField />

      <AnimatePresence mode="wait">
        {currentView === "welcome" ? (
          <motion.div
            key="welcome"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10"
          >
            <WelcomeScreen onCreateIdentity={handleCreateIdentity} isCreating={isCreating} />
          </motion.div>
        ) : currentView === "app" && identity ? (
          <motion.div
            key="app"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="relative z-10 min-h-screen"
          >
            <BrowserChrome
              identity={{ id: identity.id, flowBalance: identity.flowBalance }}
              onNavigate={handleNavigate}
              currentUrl={currentUrl}
            >
              <Suspense fallback={<LazyFallback label="جارٍ تحميل المتصفّح..." />}>
                <BrowserContent
                  url={currentUrl}
                  identity={identity}
                  transactions={transactions}
                  onNavigate={handleNavigate}
                  onOpenAppStore={handleOpenAppStore}
                />
              </Suspense>
            </BrowserChrome>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {identity && isAppStoreOpen && (
        <Suspense fallback={null}>
          <AppStore
            isOpen={isAppStoreOpen}
            onClose={() => setIsAppStoreOpen(false)}
            identityId={identity.id}
          />
        </Suspense>
      )}
    </div>
  );
}
