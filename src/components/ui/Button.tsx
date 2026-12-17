import { ActivityIndicator, Pressable, Text, type PressableProps } from "react-native";
import * as Haptics from "expo-haptics";
import type { ReactNode } from "react";

interface ButtonProps extends PressableProps {
  label: string;
  variant?: "primary" | "secondary" | "emerald";
  loading?: boolean;
  rightIcon?: ReactNode;
  className?: string;
}

export function Button({
  label,
  variant = "primary",
  loading = false,
  disabled,
  rightIcon,
  className = "",
  onPress,
  ...rest
}: ButtonProps) {
  const isDisabled = disabled || loading;

  const containerStyles = {
    primary: "bg-obsidian active:bg-obsidian-muted",
    secondary: "bg-surface border border-surface-border active:bg-surface-subtle",
    emerald: "bg-emerald-brand active:bg-emerald-dark",
  }[variant];

  const textStyles = {
    primary: "text-surface",
    secondary: "text-obsidian",
    emerald: "text-surface",
  }[variant];

  const handlePress: PressableProps["onPress"] = (event) => {
    if (!isDisabled) {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      onPress?.(event);
    }
  };

  return (
    <Pressable
      disabled={isDisabled}
      onPress={handlePress}
      className={`h-14 rounded-2xl flex-row items-center justify-center gap-2 px-5 ${containerStyles} ${
        isDisabled ? "opacity-50" : ""
      } ${className}`}
      {...rest}
    >
      {loading ? (
        <ActivityIndicator color={variant === "secondary" ? "#0B0F19" : "#FFFFFF"} />
      ) : (
        <>
          <Text className={`font-semibold text-base ${textStyles}`}>{label}</Text>
          {rightIcon}
        </>
      )}
    </Pressable>
  );
}