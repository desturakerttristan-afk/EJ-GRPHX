export type ProductionCostRow = {
  total_cost: number | string | null;
  materials_cost?: number | string | null;
  materials_cost_status?: string | null;
};

export function comparableProductionCost(cost: ProductionCostRow): number | null {
  if (cost.materials_cost_status === 'missing_recipe') return null;
  const manualCost = Number(cost.total_cost || 0);
  const automaticMaterialsCost = cost.materials_cost_status === 'complete'
    ? Number(cost.materials_cost || 0)
    : 0;
  return manualCost + automaticMaterialsCost;
}
