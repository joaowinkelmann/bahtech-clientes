import { describe, expect, it } from 'bun:test';
import { Customer, type CustomerProps } from '../../../src/Customers/Domain/Customer';
import { CustomerStatus } from '../../../src/Customers/Domain/CustomerStatus';
import { DomainError } from '../../../src/Shared/Domain/DomainError';

export const validInput = {
  name: '  Maria   da Silva ',
  cpf: '529.982.247-25',
  phone: '(51) 92004-4576',
  address: {
    cep: '90010-150',
    city: 'Porto Alegre',
    state: 'rs',
    street: 'Rua dos Andradas',
    district: 'Centro Histórico',
    number: '1001',
    complement: '',
  },
};

const now = new Date('2026-12-16T10:00:00Z');

describe('Customer.register', () => {
  it('preserva e-mail omitido por clientes antigos da API e permite removê-lo explicitamente', () => {
    const c = Customer.register({ ...validInput, email: ' Maria@EXAMPLE.COM ' }, { id: 'c1', now });
    expect(c.toSnapshot().email).toBe('Maria@example.com');
    c.update(validInput, now);
    expect(c.toSnapshot().email).toBe('Maria@example.com');
    c.update({ ...validInput, email: null }, now);
    expect(c.toSnapshot().email).toBeNull();
  });

  it('rejeita e-mail inválido', () => {
    expect(() => Customer.register({ ...validInput, email: 'maria' }, { id: 'c1', now })).toThrow(DomainError);
  });

  it('cria cliente pendente com dados normalizados', () => {
    const c = Customer.register(validInput, { id: 'c1', now });
    expect(c.name).toBe('Maria da Silva');
    expect(c.cpf.value).toBe('52998224725');
    expect(c.address.state.value).toBe('RS');
    expect(c.address.complement).toBeNull();
    expect(c.status).toBe(CustomerStatus.Pending);
    expect(c.createdAt).toEqual(now);
  });

  it('monta o endereço completo para a listagem', () => {
    const c = Customer.register({ ...validInput, address: { ...validInput.address, complement: 'Sala 3' } }, { id: 'c1', now });
    expect(c.fullAddress).toBe('Rua dos Andradas, 1001 - Sala 3, Centro Histórico, Porto Alegre/RS, 90010-150');
  });

  it.each([
    ['name', { name: ' ' }],
    ['name', { name: 'A' }],
    ['address.city', { address: { ...validInput.address, city: '' } }],
    ['address.street', { address: { ...validInput.address, street: ' ' } }],
    ['address.district', { address: { ...validInput.address, district: '' } }],
    ['address.number', { address: { ...validInput.address, number: '' } }],
  ])('exige o campo obrigatório %s', (field, patch) => {
    try {
      Customer.register({ ...validInput, ...patch } as typeof validInput, { id: 'c1', now });
      throw new Error('deveria falhar');
    } catch (e) {
      expect(e).toBeInstanceOf(DomainError);
      expect((e as DomainError).field).toBe(field);
    }
  });

  it('acumula todos os erros de validação de uma vez', () => {
    try {
      Customer.register({ ...validInput, name: '', cpf: '1', phone: '2' }, { id: 'c1', now });
      throw new Error('deveria falhar');
    } catch (e) {
      const fields = (e as DomainError).details.map((d) => d.field);
      expect(fields).toEqual(expect.arrayContaining(['name', 'cpf', 'phone']));
    }
  });
});

describe('Ciclo de vida do cliente', () => {
  const fresh = () => Customer.register(validInput, { id: 'c1', now });

  it('pendente -> ativo', () => {
    const c = fresh();
    c.activate(now);
    expect(c.status).toBe(CustomerStatus.Active);
  });

  it('ativo -> suspenso exige motivo', () => {
    const c = fresh();
    c.activate(now);
    expect(() => c.suspend('  ', now)).toThrow(DomainError);
    c.suspend('Inadimplência', now);
    expect(c.status).toBe(CustomerStatus.Suspended);
    expect(c.statusReason).toBe('Inadimplência');
  });

  it('cliente suspenso não volta a ativo', () => {
    const c = fresh();
    c.activate(now);
    c.suspend('Inadimplência', now);
    expect(() => c.activate(now)).toThrow(DomainError);
    expect(c.status).toBe(CustomerStatus.Suspended);
  });

  it('qualquer estado -> inativo, com motivo', () => {
    const c = fresh();
    c.inactivate('Pedido do cliente', now);
    expect(c.status).toBe(CustomerStatus.Inactive);
    expect(c.isInactive).toBe(true);
  });

  it('não suspende cliente pendente', () => {
    expect(() => fresh().suspend('x', now)).toThrow(/transição/i);
  });

  it('não ativa cliente já ativo', () => {
    const c = fresh();
    c.activate(now);
    expect(() => c.activate(now)).toThrow(DomainError);
  });

  it('não edita cliente inativo', () => {
    const c = fresh();
    c.inactivate('Cadastro duplicado', now);
    expect(() => c.update(validInput, now)).toThrow(/inativo/i);
  });

  it('cliente inativo não volta a ativo', () => {
    const c = fresh();
    c.inactivate('Cadastro duplicado', now);
    expect(() => c.activate(now)).toThrow(DomainError);
    expect(c.status).toBe(CustomerStatus.Inactive);
  });

  it('update troca dados e atualiza updatedAt', () => {
    const c = fresh();
    const later = new Date('2026-12-17T10:00:00Z');
    c.update({ ...validInput, name: 'Maria Souza' }, later);
    expect(c.name).toBe('Maria Souza');
    expect(c.updatedAt).toEqual(later);
  });

  it('snapshot e restore são simétricos', () => {
    const c = fresh();
    const props: CustomerProps = c.toSnapshot();
    expect(Customer.restore(props).toSnapshot()).toEqual(props);
  });
});
