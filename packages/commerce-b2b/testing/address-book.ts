import {
  AddressBookAccessDenied,
  AddressBookEntry,
  AddressBookEntryNotFound,
  normalizeAddressTypes,
} from "@repo/commerce-core/domain/address-book";
import type {
  AddressBookReference,
  SaveAddressBookEntryInput,
} from "@repo/commerce-core/domain/address-book";
import type { CommerceBusinessUnitId } from "@repo/commerce-core/domain/commerce-account";
import { AddressBook } from "@repo/commerce-core/services/address-book";
import { CommerceContext } from "@repo/commerce-core/services/commerce-context";
import { Effect, Layer, Ref } from "effect";

export const companyAddressBookLayerMemory = () =>
  Layer.effect(
    AddressBook,
    Effect.gen(function* () {
      const commerceContext = yield* CommerceContext;
      const companyPrincipal = CommerceContext.companyPrincipal().pipe(
        Effect.provideService(CommerceContext, commerceContext)
      );
      const state = yield* Ref.make<
        ReadonlyMap<CommerceBusinessUnitId, readonly AddressBookEntry[]>
      >(new Map());

      const list = Effect.fn("AddressBook.list")(function* () {
        const customerPrincipal = yield* companyPrincipal;
        const current = yield* Ref.get(state);
        return current.get(customerPrincipal.businessUnitId) ?? [];
      });

      const get = Effect.fn("AddressBook.get")(function* (
        reference: AddressBookReference
      ) {
        const entries = yield* list();
        const entry = entries.find(
          (candidate) => candidate.reference === reference
        );

        if (!entry) {
          return yield* new AddressBookEntryNotFound({
            message: "Address Book entry does not exist",
            reference,
          });
        }

        return entry;
      });

      const save = Effect.fn("AddressBook.save")(function* (
        input: SaveAddressBookEntryInput
      ) {
        const customerPrincipal = yield* companyPrincipal;
        const { businessUnitId } = customerPrincipal;
        const current = yield* Ref.get(state);
        const entries = current.get(businessUnitId) ?? [];
        const existing = entries.find(
          (candidate) => candidate.reference === input.reference
        );

        if (existing) {
          return existing;
        }

        const entry = new AddressBookEntry({
          address: input.address,
          defaultBilling: input.defaultBilling,
          defaultShipping: input.defaultShipping,
          reference: input.reference,
          types: normalizeAddressTypes(input.types, input),
        });
        const previousEntries = entries.map(
          (candidate) =>
            new AddressBookEntry({
              address: candidate.address,
              defaultBilling: input.defaultBilling
                ? false
                : candidate.defaultBilling,
              defaultShipping: input.defaultShipping
                ? false
                : candidate.defaultShipping,
              reference: candidate.reference,
              types: candidate.types,
            })
        );

        yield* Ref.set(
          state,
          new Map(current).set(businessUnitId, [...previousEntries, entry])
        );

        return entry;
      });

      return AddressBook.of({
        change: (_reference, { operation }) =>
          Effect.fail(
            new AddressBookAccessDenied({
              message: "These address changes require personal purchasing",
              operation,
            })
          ),
        get,
        list,
        save,
      });
    })
  );
