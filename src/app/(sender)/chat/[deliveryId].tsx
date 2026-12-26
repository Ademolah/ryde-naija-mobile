import { useLocalSearchParams } from "expo-router";
import { DeliveryChatView } from "@/components/chat/DeliveryChatView";

export default function SenderDeliveryChatScreen() {
  const { deliveryId } = useLocalSearchParams<{ deliveryId?: string | string[] }>();
  const resolvedId = Array.isArray(deliveryId) ? deliveryId[0] : deliveryId;

  if (!resolvedId) return null;
  return <DeliveryChatView deliveryId={resolvedId} />;
}