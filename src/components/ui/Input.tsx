import { View, Text, TextInput, type TextInputProps } from "react-native";

interface InputProps extends TextInputProps {
  label: string;
  error?: string;
}

export function Input({ label, error, ...rest }: InputProps) {
  return (
    <View className="gap-1.5">
      <Text className="font-medium text-sm text-obsidian">{label}</Text>
      <TextInput
        placeholderTextColor="#94A3B8"
        className={`h-13 min-h-[52px] px-4 rounded-xl bg-surface-subtle border font-sans text-base text-obsidian ${
          error ? "border-red-500" : "border-surface-border focus:border-obsidian"
        }`}
        {...rest}
      />
      {error ? <Text className="font-medium text-xs text-red-600">{error}</Text> : null}
    </View>
  );
}