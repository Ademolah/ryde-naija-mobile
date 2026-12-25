import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  Text,
  TextInput,
  View,
} from "react-native";
import * as Haptics from "expo-haptics";
import {
  CheckCircle2,
  MapPin,
  Navigation,
  PlusCircle,
  Search,
  X,
} from "lucide-react-native";
import {
  extractApiError,
  getCityLabel,
  searchPlaces,
  type CityCode,
  type PlaceSuggestion,
} from "@/lib/places";

interface AddressAutocompleteInputProps {
  label: string;
  placeholder: string;
  cityCode: CityCode;
  value: PlaceSuggestion | null;
  biasCoords?: { lat: number; lng: number } | null;
  onSelect: (place: PlaceSuggestion) => void;
  onClear: () => void;
  onPressDropPin: (draftQuery: string) => void;
}

export function AddressAutocompleteInput({
  label,
  placeholder,
  cityCode,
  value,
  biasCoords,
  onSelect,
  onClear,
  onPressDropPin,
}: AddressAutocompleteInputProps) {
  const [query, setQuery] = useState(value?.name ?? "");
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);

  const prevCityRef = useRef<CityCode>(cityCode);
  const requestSeqRef = useRef(0);
  const biasLat = biasCoords?.lat;
  const biasLng = biasCoords?.lng;

  // Sync display text whenever parent selects a place (e.g. from DropPinModal)
  useEffect(() => {
    if (value) {
      setQuery(value.name);
      setOpen(false);
      setSuggestions([]);
      setErrorMsg(null);
    }
  }, [value?.placeId, value?.name]);

  // Reset input cleanly when the user switches launch cities
  useEffect(() => {
    if (prevCityRef.current !== cityCode) {
      prevCityRef.current = cityCode;
      setQuery("");
      setSuggestions([]);
      setAttribution(null);
      setErrorMsg(null);
      setOpen(false);
      setLoading(false);
    }
  }, [cityCode]);

  // Debounced autocomplete fetch
  useEffect(() => {
    const trimmed = query.trim();

    if (!open || value || trimmed.length < 2) {
      setLoading(false);
      if (trimmed.length < 2) {
        setSuggestions([]);
        setAttribution(null);
        setErrorMsg(null);
      }
      return;
    }

    const seq = ++requestSeqRef.current;
    const controller = new AbortController();

    const timer = setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await searchPlaces({
          q: trimmed,
          cityCode,
          lat: biasLat,
          lng: biasLng,
          limit: 8,
          signal: controller.signal,
        });
        if (seq !== requestSeqRef.current) return;
        setSuggestions(res.suggestions);
        setAttribution(res.attribution);
      } catch (err: unknown) {
        const e = err as { name?: string; code?: string };
        if (e?.name === "CanceledError" || e?.name === "AbortError" || e?.code === "ERR_CANCELED") {
          return;
        }
        if (seq !== requestSeqRef.current) return;
        setErrorMsg(extractApiError(err, "Could not search addresses."));
        setSuggestions([]);
        setAttribution(null);
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
        }
      }
    }, 280);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, cityCode, biasLat, biasLng, open, value]);

  const handleChangeText = (text: string) => {
    setQuery(text);
    if (value) {
      onClear();
    }
    setOpen(text.trim().length >= 2);
  };

  const handleClear = () => {
    void Haptics.selectionAsync();
    setQuery("");
    setSuggestions([]);
    setAttribution(null);
    setErrorMsg(null);
    setOpen(false);
    onClear();
  };

  const handlePick = (item: PlaceSuggestion) => {
    void Haptics.selectionAsync();
    setQuery(item.name);
    setOpen(false);
    setSuggestions([]);
    setErrorMsg(null);
    onSelect(item);
  };

  const showDropdown = open && !value && query.trim().length >= 2;
  const cityLabel = getCityLabel(cityCode);

  return (
    <View>
      <View className="flex-row items-center justify-between mb-1.5">
        <Text className="font-medium text-sm text-obsidian">{label}</Text>
        <Pressable
          onPress={() => {
            setOpen(false);
            onPressDropPin(query.trim());
          }}
          hitSlop={8}
        >
          <Text className="font-medium text-xs text-slate-secondary">
            Add missing place
          </Text>
        </Pressable>
      </View>

      <View
        className={`flex-row items-center gap-2.5 rounded-xl border bg-surface px-3.5 py-3 ${
          focused ? "border-obsidian" : "border-surface-border"
        }`}
      >
        <Search size={16} color={focused ? "#0B0F19" : "#64748B"} />
        <TextInput
          value={query}
          onChangeText={handleChangeText}
          onFocus={() => {
            setFocused(true);
            if (!value && query.trim().length >= 2) {
              setOpen(true);
            }
          }}
          onBlur={() => setFocused(false)}
          placeholder={placeholder}
          placeholderTextColor="#94A3B8"
          returnKeyType="search"
          autoCorrect={false}
          className="flex-1 text-sm text-obsidian p-0"
        />
        {loading ? (
          <ActivityIndicator size="small" color="#0B0F19" />
        ) : query.length > 0 ? (
          <Pressable onPress={handleClear} hitSlop={8}>
            <X size={16} color="#64748B" />
          </Pressable>
        ) : null}
      </View>

      {/* Selected place confirmation hint */}
      {value ? (
        <View className="flex-row items-center justify-between mt-1.5 px-1">
          <View className="flex-row items-center gap-1.5 flex-1 pr-2">
            {value.source === "senddly" ? (
              <CheckCircle2 size={13} color="#059669" />
            ) : (
              <MapPin size={13} color="#64748B" />
            )}
            <Text
              numberOfLines={1}
              className="text-xs text-slate-secondary flex-1"
            >
              {value.subtitle || `${value.lat.toFixed(4)}, ${value.lng.toFixed(4)}`}
            </Text>
          </View>
          {value.plusCode ? (
            <Text className="text-[11px] font-medium text-obsidian">
              {value.plusCode}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Autocomplete dropdown (mapped inside View — safe inside ScrollView) */}
      {showDropdown ? (
        <View className="mt-1.5 rounded-xl border border-surface-border bg-surface overflow-hidden">
          {loading && suggestions.length === 0 ? (
            <View className="flex-row items-center gap-2 px-3.5 py-3">
              <ActivityIndicator size="small" color="#0B0F19" />
              <Text className="text-xs text-slate-secondary">
                Searching {cityLabel}...
              </Text>
            </View>
          ) : errorMsg ? (
            <Text className="text-xs text-red-600 px-3.5 py-3">{errorMsg}</Text>
          ) : suggestions.length === 0 ? (
            <Text className="text-xs text-slate-secondary px-3.5 py-3">
              No matches found in {cityLabel}.
            </Text>
          ) : (
            suggestions.map((item, idx) => (
              <Pressable
                key={`${item.source}:${item.placeId}`}
                onPress={() => handlePick(item)}
                className={`flex-row items-center gap-3 px-3.5 py-3 active:bg-surface-subtle ${
                  idx > 0 ? "border-t border-surface-border" : ""
                }`}
              >
                <View className="w-7 h-7 rounded-full bg-surface-subtle items-center justify-center">
                  {item.source === "senddly" ? (
                    <CheckCircle2 size={15} color="#059669" />
                  ) : item.source === "osm" ? (
                    <Navigation size={14} color="#64748B" />
                  ) : (
                    <MapPin size={14} color="#0B0F19" />
                  )}
                </View>

                <View className="flex-1">
                  <View className="flex-row items-center gap-1.5">
                    <Text
                      numberOfLines={1}
                      className="text-sm font-semibold text-obsidian shrink"
                    >
                      {item.name}
                    </Text>
                    {item.verifiedByRider ? (
                      <View className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200">
                        <Text className="text-[10px] font-semibold text-emerald-700">
                          Verified
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {item.subtitle ? (
                    <Text
                      numberOfLines={1}
                      className="text-xs text-slate-secondary mt-0.5"
                    >
                      {item.subtitle}
                    </Text>
                  ) : null}
                </View>

                {item.distanceKm !== null ? (
                  <Text className="text-xs text-slate-secondary">
                    {item.distanceKm.toFixed(1)} km
                  </Text>
                ) : null}
              </Pressable>
            ))
          )}

          {/* Persistent fallback to save brand-new estates/gates into senddly_places */}
          <Pressable
            onPress={() => {
              setOpen(false);
              onPressDropPin(query.trim());
            }}
            className="flex-row items-center gap-2.5 px-3.5 py-3 bg-surface-subtle border-t border-surface-border active:opacity-80"
          >
            <PlusCircle size={15} color="#0B0F19" />
            <Text className="text-xs font-semibold text-obsidian flex-1">
              Can&apos;t find it? Save a pin &amp; landmark note
            </Text>
          </Pressable>

          {/* ODbL attribution shown only when OpenStreetMap results are present */}
          {attribution ? (
            <View className="px-3.5 py-1.5 bg-surface-subtle border-t border-surface-border">
              <Text className="text-[10px] text-slate-secondary">
                {attribution}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}