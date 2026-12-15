import React from "react";
import { View, ScrollView, Text } from "react-native";

const FALLBACK_COLORS = {
  background: "#05060A",
  panel: "rgba(255,255,255,0.06)",
  border: "rgba(255,255,255,0.12)",
  primaryText: "#F5F7FF",
  secondaryText: "#B7BDCF",
  tertiaryText: "#8E95A9",
};

type State = {
  error: Error | null;
  componentStack?: string;
};

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // eslint-disable-next-line no-console
    console.error("[baymax] uncaught error", error, info.componentStack);
    this.setState({ componentStack: info.componentStack });
  }

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <View style={{ flex: 1, backgroundColor: FALLBACK_COLORS.background, padding: 24 }}>
        <Text style={{ color: FALLBACK_COLORS.primaryText, fontSize: 28, fontWeight: "700" }}>
          Something went wrong
        </Text>
        <Text style={{ marginTop: 8, color: FALLBACK_COLORS.secondaryText, fontSize: 15 }}>
          Baymax hit an unexpected error. Please restart the app and try again.
        </Text>
        <ScrollView style={{ marginTop: 24 }}>
          <View
            style={{
              padding: 16,
              borderRadius: 16,
              backgroundColor: FALLBACK_COLORS.panel,
              borderWidth: 1,
              borderColor: FALLBACK_COLORS.border,
            }}
          >
            <Text style={{ color: FALLBACK_COLORS.primaryText, fontFamily: "monospace" }}>
              {String(this.state.error.message || this.state.error)}
            </Text>
            {this.state.componentStack ? (
              <Text style={{ marginTop: 16, color: FALLBACK_COLORS.tertiaryText, fontFamily: "monospace" }}>
                {this.state.componentStack}
              </Text>
            ) : null}
          </View>
        </ScrollView>
      </View>
    );
  }
}
