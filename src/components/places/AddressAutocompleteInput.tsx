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
  CornerDownLeft,
  MapPin,
  Navigation,
  Search,
  X,
} from "lucide-react-native";
import {
  extractApiError,
  getCityLabel,
  looksLikeSpecificAddress,
  resolveCustomAddress,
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
}

export function AddressAutocompleteInput({
  label,
  placeholder,
  cityCode,
  value,
  biasCoords,
  onSelect,
  onClear,
}: AddressAutocompleteInputProps) {
  const [query, setQuery] = useState(value?.name ?? "");
  const [focused, setFocused] = useState(false);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [resolvingCustom, setResolvingCustom] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [attribution, setAttribution] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);

  const prevCityRef = useRef<CityCode>(cityCode);
  const requestSeqRef = useRef(0);
  const resolveSeqRef = useRef(0);
  const searchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  const biasLat = biasCoords?.lat;
  const biasLng = biasCoords?.lng;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (searchTimerRef.current) clearTimeout(searchTimerRef.current);
      searchAbortRef.current?.abort();
    };
  }, []);

  const cancelPendingSearch = () => {
    requestSeqRef.current += 1;
    if (searchTimerRef.current) {
      clearTimeout(searchTimerRef.current);
      searchTimerRef.current = null;
    }
    searchAbortRef.current?.abort();
    searchAbortRef.current = null;
  };

  // Sync display text whenever parent updates selection
  useEffect(() => {
    if (value) {
      setQuery(value.name);
      setOpen(false);
      setSuggestions([]);
      setErrorMsg(null);
      setResolvingCustom(false);
    }
  }, [value?.placeId, value?.name]);

  // Reset input cleanly when the user switches launch cities
  useEffect(() => {
    if (prevCityRef.current !== cityCode) {
      prevCityRef.current = cityCode;
      cancelPendingSearch();
      resolveSeqRef.current += 1;
      setQuery("");
      setSuggestions([]);
      setAttribution(null);
      setErrorMsg(null);
      setOpen(false);
      setLoading(false);
      setResolvingCustom(false);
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
    searchAbortRef.current = controller;

    const timer = setTimeout(async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = await searchPlaces({
          q: trimmed,
          cityCode,
          lat: biasLat,
          lng: biasLng,
          limit: 6,
          signal: controller.signal,
        });
        if (seq !== requestSeqRef.current || !mountedRef.current) return;
        setSuggestions(res.suggestions);
        setAttribution(res.attribution);
      } catch (err: unknown) {
        const e = err as { name?: string; code?: string };
        if (
          e?.name === "CanceledError" ||
          e?.name === "AbortError" ||
          e?.code === "ERR_CANCELED"
        ) {
          return;
        }
        if (seq !== requestSeqRef.current || !mountedRef.current) return;
        setErrorMsg(extractApiError(err, "Could not search addresses."));
        setSuggestions([]);
        setAttribution(null);
      } finally {
        if (seq === requestSeqRef.current && mountedRef.current) {
          setLoading(false);
        }
      }
    }, 280);

    searchTimerRef.current = timer;

    return () => {
      clearTimeout(timer);
      controller.abort();
      if (searchTimerRef.current === timer) searchTimerRef.current = null;
      if (searchAbortRef.current === controller) searchAbortRef.current = null;
    };
  }, [query, cityCode, biasLat, biasLng, open, value]);

  const handleChangeText = (text: string) => {
    resolveSeqRef.current += 1;
    setResolvingCustom(false);
    setQuery(text);
    if (value) {
      onClear();
    }
    setOpen(text.trim().length >= 2);
  };

  const handleClear = () => {
    void Haptics.selectionAsync();
    cancelPendingSearch();
    resolveSeqRef.current += 1;
    setQuery("");
    setSuggestions([]);
    setAttribution(null);
    setErrorMsg(null);
    setOpen(false);
    setLoading(false);
    setResolvingCustom(false);
    onClear();
  };

  const handlePick = (item: PlaceSuggestion) => {
    void Haptics.selectionAsync();
    cancelPendingSearch();
    resolveSeqRef.current += 1;
    setQuery(item.name);
    setOpen(false);
    setSuggestions([]);
    setErrorMsg(null);
    setResolvingCustom(false);
    onSelect(item);
  };

  const handleUseCustom = async () => {
    const trimmed = query.trim();
    if (trimmed.length < 3 || resolvingCustom) return;

    void Haptics.selectionAsync();
    cancelPendingSearch();
    const seq = ++resolveSeqRef.current;
    setLoading(false);
    setResolvingCustom(true);

    const customPlace = await resolveCustomAddress({
      rawQuery: trimmed,
      cityCode,
      biasCoords:
        typeof biasLat === "number" && typeof biasLng === "number"
          ? { lat: biasLat, lng: biasLng }
          : null,
      existingSuggestions: suggestions,
    });

    if (!mountedRef.current || seq !== resolveSeqRef.current) return;

    setResolvingCustom(false);
    setQuery(customPlace.name);
    setOpen(false);
    setSuggestions([]);
    setAttribution(null);
    setErrorMsg(null);
    onSelect(customPlace);
  };

  const trimmed = query.trim();
  const canUseCustom = trimmed.length >= 3;
  const showDropdown = open && !value && trimmed.length >= 2;
  const pinCustomToTop =
    canUseCustom &&
    (loading || suggestions.length === 0 || looksLikeSpecificAddress(trimmed));
  const cityLabel = getCityLabel(cityCode);

  const renderUseCustomRow = (withTopBorder: boolean) => (
    <Pressable
      key="use-custom-address"
      onPress={() => void handleUseCustom()}
      disabled={resolvingCustom}
      className={`flex-row items-center gap-3 px-3.5 py-3 bg-surface-subtle active:opacity-80 ${
        withTopBorder ? "border-t border-surface-border" : ""
      }`}
    >
      <View className="w-7 h-7 rounded-full bg-obsidian items-center justify-center">
        {resolvingCustom ? (
          <ActivityIndicator size="small" color="#FFFFFF" />
        ) : (
          <CornerDownLeft size={14} color="#FFFFFF" />
        )}
      </View>
      <View className="flex-1">
        <Text
          numberOfLines={1}
          className="text-sm font-semibold text-obsidian"
        >
          Use &ldquo;{trimmed}&rdquo;
        </Text>
        <Text className="text-xs text-slate-secondary mt-0.5">
          {resolvingCustom
            ? "Pinpointing address..."
            : `Use exact address in ${cityLabel}`}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <View>
      <Text className="font-medium text-sm text-obsidian mb-1.5">{label}</Text>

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
            if (!value && trimmed.length >= 2) {
              setOpen(true);
            }
          }}
          onBlur={() => setFocused(false)}
          onSubmitEditing={() => {
            if (!value && canUseCustom) {
              void handleUseCustom();
            }
          }}
          placeholder={placeholder}
          placeholderTextColor="#94A3B8"
          returnKeyType="done"
          autoCorrect={false}
          className="flex-1 text-sm text-obsidian p-0"
        />
        {loading || resolvingCustom ? (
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
              <MapPin
                size={13}
                color={value.source === "custom" ? "#0B0F19" : "#64748B"}
              />
            )}
            <Text
              numberOfLines={1}
              className="text-xs text-slate-secondary flex-1"
            >
              {value.subtitle || cityLabel}
            </Text>
          </View>
          {value.plusCode ? (
            <Text className="text-[11px] font-medium text-obsidian">
              {value.plusCode}
            </Text>
          ) : null}
        </View>
      ) : null}

      {/* Autocomplete dropdown */}
      {showDropdown ? (
        <View className="mt-1.5 rounded-xl border border-surface-border bg-surface overflow-hidden">
          {pinCustomToTop ? renderUseCustomRow(false) : null}

          {loading && suggestions.length === 0 ? (
            <View
              className={`flex-row items-center gap-2 px-3.5 py-3 ${
                pinCustomToTop ? "border-t border-surface-border" : ""
              }`}
            >
              <ActivityIndicator size="small" color="#0B0F19" />
              <Text className="text-xs text-slate-secondary">
                Searching {cityLabel}...
              </Text>
            </View>
          ) : errorMsg ? (
            <Text
              className={`text-xs text-slate-secondary px-3.5 py-3 ${
                pinCustomToTop ? "border-t border-surface-border" : ""
              }`}
            >
              {canUseCustom
                ? "Tap above to continue with your exact address."
                : errorMsg}
            </Text>
          ) : (
            suggestions.map((item, idx) => (
              <Pressable
                key={`${item.source}:${item.placeId}`}
                onPress={() => handlePick(item)}
                className={`flex-row items-center gap-3 px-3.5 py-3 active:bg-surface-subtle ${
                  pinCustomToTop || idx > 0
                    ? "border-t border-surface-border"
                    : ""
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

          {canUseCustom && !pinCustomToTop
            ? renderUseCustomRow(true)
            : null}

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