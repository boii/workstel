<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { locale } from '../../../i18n';
import { parseOffers, vaultRpc, VaultRequestError } from '../live-api';
import type { TransferOffer } from '../live-api';
import { useVaultMessages } from '../composables/useVaultMessages';
/** Offboarding offers to the signed-in user. Nothing moves until they accept here. */
const emit = defineEmits<{ changed: [message: string] }>();
const messages = useVaultMessages();
const offers = ref<TransferOffer[]>([]);
const deciding = ref<string | null>(null);
const failure = ref('');
let disposed = false;
async function load() {
  try {
    const result = await vaultRpc('vault_transfer_offers', {});
    if (!disposed) offers.value = parseOffers(result.data);
  } catch {
    // Servers without offers, or a temporary password, show nothing here.
    if (!disposed) offers.value = [];
  }
}
async function decide(offer: TransferOffer, accept: boolean) {
  if (deciding.value) return;
  deciding.value = offer.id;
  failure.value = '';
  try {
    const result = await vaultRpc('vault_transfer_offer_decide', {
      p_offer_id: offer.id,
      p_accept: accept,
      // Acceptance covers exactly the accounts shown; the server refuses if that list changed.
      p_account_ids: accept ? offer.accounts.map((account) => account.id) : null,
    });
    const moved = Number(result.data?.transferred);
    emit(
      'changed',
      accept
        ? messages.value.offerAccepted + ' ' + (Number.isSafeInteger(moved) ? moved : 0)
        : messages.value.offerDeclined,
    );
  } catch (error) {
    const code = error instanceof VaultRequestError ? error.code : '';
    failure.value =
      code === 'OFFER_UNAVAILABLE'
        ? messages.value.offerUnavailable
        : code === 'OFFER_CHANGED'
          ? messages.value.offerChanged
          : code === 'SESSION_EXPIRED'
            ? messages.value.offerSessionExpired
            : messages.value.loadError;
  } finally {
    deciding.value = null;
    await load();
  }
}
const day = (value: string) =>
  new Intl.DateTimeFormat(locale.value === 'id' ? 'id-ID' : 'en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
onMounted(load);
onUnmounted(() => {
  disposed = true;
});
</script>
<template>
  <section
    v-if="offers.length || failure"
    class="vault-offers"
    :aria-label="messages.offerTitle"
  >
    <v-alert
      v-if="failure"
      type="error"
      variant="tonal"
      density="compact"
      role="alert"
      >{{ failure }}</v-alert
    >
    <v-alert
      v-for="offer in offers"
      :key="offer.id"
      type="info"
      variant="tonal"
      :title="messages.offerTitle"
    >
      <p>
        {{ messages.offerFrom }}: <strong>{{ offer.fromEmail }}</strong> · {{ messages.offerBy }}:
        {{ offer.requestedByEmail }} · {{ messages.offerUntil }} {{ day(offer.expiresAt) }}
      </p>
      <ul class="vault-offers-list">
        <li
          v-for="account in offer.accounts"
          :key="account.id"
        >
          {{ account.name }} <small>· {{ account.departmentName }}</small>
        </li>
      </ul>
      <p v-if="offer.notMovable">{{ messages.offerNotMovable }} {{ offer.notMovable }}</p>
      <p class="vault-offers-hint">{{ messages.offerAcceptHint }}</p>
      <div class="vault-offers-actions">
        <v-btn
          color="primary"
          :loading="deciding === offer.id"
          :disabled="!!deciding || !offer.accounts.length"
          @click="decide(offer, true)"
          >{{ messages.offerAccept }}</v-btn
        >
        <v-btn
          variant="tonal"
          :disabled="!!deciding"
          @click="decide(offer, false)"
          >{{ messages.offerDecline }}</v-btn
        >
      </div>
    </v-alert>
  </section>
</template>
<style scoped>
.vault-offers {
  display: grid;
  gap: var(--workstel-space-3);
  margin-bottom: var(--workstel-space-4);
}
.vault-offers-list {
  margin: var(--workstel-space-2) 0;
  padding-left: var(--workstel-space-5);
}
.vault-offers-hint {
  color: var(--workstel-text-secondary);
  font-size: var(--workstel-font-xs);
}
.vault-offers-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--workstel-space-2);
  margin-top: var(--workstel-space-3);
}
</style>
