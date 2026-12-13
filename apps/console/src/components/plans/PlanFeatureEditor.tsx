import { useRef } from 'react';

import type { PlanVersionProductInput, Product } from '@/lib/api/types';
import { decodeHtmlEntities } from '@/lib/utils';

export const MAX_PLAN_LIMIT = 2147483647;

export interface SelectedProduct extends Omit<
  PlanVersionProductInput,
  'limit_value'
> {
  limit_value: number | null;
}

export function hasInvalidPlanLimits(products: SelectedProduct[]) {
  return products.some(
    ({ is_unlimited, limit_value }) =>
      !is_unlimited &&
      (limit_value === null ||
        !Number.isInteger(limit_value) ||
        limit_value < 0 ||
        limit_value > MAX_PLAN_LIMIT),
  );
}

export function toPlanProductInput(
  product: SelectedProduct,
): PlanVersionProductInput {
  return {
    ...product,
    limit_value: product.is_unlimited ? 0 : (product.limit_value ?? 0),
  };
}

interface PlanFeatureEditorProps {
  catalog: Product[];
  selected: SelectedProduct[];
  onChange: (products: SelectedProduct[]) => void;
  disabled?: boolean;
}

export function PlanFeatureEditor({
  catalog,
  selected,
  onChange,
  disabled,
}: PlanFeatureEditorProps) {
  const previousSelections = useRef(new Map<string, SelectedProduct[]>());
  const selection = new Map(
    selected.map((product) => [product.product_id, product]),
  );
  const grouped = new Map<string, Product[]>();
  for (const product of catalog) {
    const products = grouped.get(product.feature_id) ?? [];
    products.push(product);
    grouped.set(product.feature_id, products);
  }
  const features = Array.from(grouped.values()).sort(([first], [second]) =>
    (first.feature_name || first.feature_key).localeCompare(
      second.feature_name || second.feature_key,
    ),
  );

  const changeProducts = (ids: string[], replacements: SelectedProduct[]) =>
    onChange([
      ...selected.filter((product) => !ids.includes(product.product_id)),
      ...replacements,
    ]);

  if (!features.length) {
    return (
      <p className='text-sm text-textSecondary'>
        No catalog features are available for this plan.
      </p>
    );
  }

  return (
    <fieldset
      disabled={disabled}
      className='min-w-0 divide-y divide-border rounded-lg border border-border'
    >
      {features.map((products) => {
        const feature = products[0];
        const featureName = decodeHtmlEntities(
          feature.feature_name || feature.feature_key,
        );
        const booleanProducts = products.filter(
          (product) => product.constraint_type === 'BOOLEAN',
        );
        const limits = products.filter(
          (product) => product.constraint_type !== 'BOOLEAN',
        );
        const isEnabled = (product: Product) => {
          const setting = selection.get(product.id);
          return Boolean(
            setting &&
            (setting.is_unlimited || (setting.limit_value ?? 0) >= 1),
          );
        };
        const included =
          booleanProducts.some(isEnabled) ||
          limits.some((product) => selection.has(product.id));
        const showBooleanProducts =
          booleanProducts.length > 1 ||
          booleanProducts.some((product) => !isEnabled(product));

        return (
          <div key={feature.feature_id} className='px-4 py-3'>
            <label className='flex cursor-pointer items-center justify-between gap-4'>
              <span className='font-medium text-textPrimary'>
                {featureName}
              </span>
              <span className='flex shrink-0 items-center gap-2'>
                <span aria-hidden='true' className='text-sm text-textSecondary'>
                  {included ? 'On' : 'Off'}
                </span>
                <input
                  type='checkbox'
                  role='switch'
                  checked={included}
                  onChange={(event) => {
                    const ids = products.map((product) => product.id);
                    if (!event.target.checked) {
                      previousSelections.current.set(
                        feature.feature_id,
                        selected.filter((product) =>
                          ids.includes(product.product_id),
                        ),
                      );
                      changeProducts(ids, []);
                      return;
                    }
                    const previous = previousSelections.current.get(
                      feature.feature_id,
                    );
                    changeProducts(
                      ids,
                      previous ??
                        ids.map((product_id) => ({
                          product_id,
                          limit_value: 1,
                          is_unlimited: false,
                        })),
                    );
                  }}
                  className='peer sr-only'
                />
                <span
                  aria-hidden='true'
                  className='relative h-6 w-11 rounded-full bg-gray-300 transition after:absolute after:left-0.5 after:top-0.5 after:h-5 after:w-5 after:rounded-full after:bg-white after:transition-transform peer-checked:bg-primarySolid peer-checked:after:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 peer-disabled:opacity-50'
                />
              </span>
            </label>

            {included && (limits.length > 0 || showBooleanProducts) && (
              <div className='mt-3 space-y-3'>
                {showBooleanProducts &&
                  booleanProducts.map((product) => (
                    <label
                      key={product.id}
                      className='flex items-center gap-2 text-sm text-textSecondary'
                    >
                      <input
                        type='checkbox'
                        checked={isEnabled(product)}
                        onChange={(event) =>
                          changeProducts(
                            [product.id],
                            event.target.checked
                              ? [
                                  {
                                    product_id: product.id,
                                    limit_value: 1,
                                    is_unlimited: false,
                                  },
                                ]
                              : [],
                          )
                        }
                        className='rounded border-border text-primarySolid'
                      />
                      {decodeHtmlEntities(product.title || product.code)}
                    </label>
                  ))}
                {limits.map((product) => {
                  const setting = selection.get(product.id);
                  const title = decodeHtmlEntities(
                    product.title || product.unit || product.code,
                  );
                  const inputId = `plan-limit-${product.id}`;
                  return (
                    <div
                      key={product.id}
                      className='flex flex-wrap items-end gap-x-4 gap-y-2'
                    >
                      <div>
                        <label
                          htmlFor={inputId}
                          className='mb-1 block text-sm text-textSecondary'
                        >
                          {title} limit
                        </label>
                        <input
                          id={inputId}
                          type='number'
                          min={0}
                          max={MAX_PLAN_LIMIT}
                          step={1}
                          value={
                            setting?.is_unlimited
                              ? ''
                              : (setting?.limit_value ?? '')
                          }
                          placeholder={
                            setting?.is_unlimited ? 'Unlimited' : 'Set limit'
                          }
                          disabled={setting?.is_unlimited}
                          onChange={(event) =>
                            changeProducts(
                              [product.id],
                              [
                                {
                                  product_id: product.id,
                                  limit_value:
                                    event.target.value === ''
                                      ? null
                                      : event.target.valueAsNumber,
                                  is_unlimited: false,
                                },
                              ],
                            )
                          }
                          className='h-9 w-36 rounded-md border-border text-sm disabled:bg-bgGray'
                        />
                      </div>
                      <label className='flex h-9 items-center gap-2 text-sm text-textSecondary'>
                        <input
                          type='checkbox'
                          aria-label={`Unlimited ${title.toLowerCase()}`}
                          checked={setting?.is_unlimited ?? false}
                          onChange={(event) =>
                            changeProducts(
                              [product.id],
                              [
                                {
                                  product_id: product.id,
                                  limit_value: setting?.limit_value || 1,
                                  is_unlimited: event.target.checked,
                                },
                              ],
                            )
                          }
                          className='rounded border-border text-primarySolid'
                        />
                        Unlimited
                      </label>
                      {limits.length > 1 && setting && (
                        <button
                          type='button'
                          aria-label={`Remove ${title.toLowerCase()} limit`}
                          onClick={() => changeProducts([product.id], [])}
                          className='h-9 text-sm text-textSecondary hover:underline'
                        >
                          Remove limit
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </fieldset>
  );
}
