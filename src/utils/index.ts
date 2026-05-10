import propriedadesData from '../data/propriedades.json';
import type { Jogador, Propriedade } from '../types';

const propDataTyped = propriedadesData as Record<string, Propriedade>;

export const formatBRL = (value: number | undefined) => {
  if (value === undefined) return '0,00';
  return value.toLocaleString('pt-BR');
};

export const calcularPatrimonio = (jogador: Jogador) => {
  let total = jogador.saldo || 0;
  total += jogador.poupanca || 0;

  // Soma as propriedades ativas no inventário
  (jogador.inventario || []).forEach(propKey => {
    const prop = propDataTyped[propKey];
    if (prop) total += prop.preco;
  });

  // Soma as propriedades retidas no Estado (Licitações)
  (jogador.licitacoes || []).forEach(propKey => {
    const prop = propDataTyped[propKey];
    if (prop) total += prop.preco;
  });

  return total;
};
