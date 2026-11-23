import { useCallback, useEffect, useState } from "react";
import { View, Text, Image, Pressable, StyleSheet } from "react-native";
import { router } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "../../lib/supabase";
import { routeAfterAuth } from "../../lib/route-after-auth";
import { colors, fonts } from "../../theme";

const ONBOARDING_SEEN_KEY = "gopher.onboardingSeen";

export default function SplashScreen() {
  const [offline, setOffline] = useState(false);

  const boot = useCallback(async () => {
    setOffline(false);
    const started = Date.now();

    let signedIn = false;
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      signedIn = !!session;
    } catch {
      signedIn = false;
    }
    const seen = await AsyncStorage.getItem(ONBOARDING_SEEN_KEY);

    // Brief, deliberate pause so the brand mark is actually seen,
    // per spec: "shown briefly on every app open."
    const remaining = Math.max(0, 1200 - (Date.now() - started));
    await new Promise((resolve) => setTimeout(resolve, remaining));

    // Someone already signed in goes straight to their home screen.
    if (signedIn) {
      const routed = await routeAfterAuth();
      if (!routed) setOffline(true);
      return;
    }

    const destination = seen === "true" ? "/login" : "/onboarding";
    router.replace(destination);
  }, []);

  useEffect(() => {
    boot();
  }, [boot]);

  return (
    <View style={styles.container}>
      <Image
        source={require("../../../assets/gopher-logo.png")}
        style={styles.logo}
        resizeMode="contain"
      />
      <Text style={styles.brand}>Gopher</Text>
      {offline && (
        <View style={styles.offline}>
          <Text style={styles.offlineText}>
            Couldn’t reach Gopher. Check your connection and try again.
          </Text>
          <Pressable style={styles.retry} onPress={boot}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.surfaceBase,
    alignItems: "center",
    justifyContent: "center",
  },
  logo: {
    width: 56,
    height: 56,
    marginBottom: 20,
  },
  brand: {
    fontFamily: fonts.headingBold,
    fontSize: 32,
    color: colors.textPrimary,
  },
  offline: {
    marginTop: 32,
    paddingHorizontal: 40,
    alignItems: "center",
  },
  offlineText: {
    fontFamily: fonts.bodyRegular,
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: "center",
    marginBottom: 16,
  },
  retry: {
    backgroundColor: colors.accent,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 28,
  },
  retryText: {
    fontFamily: fonts.bodySemiBold,
    fontSize: 14,
    color: colors.deep,
  },
});
