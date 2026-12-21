import test from 'node:test'
import assert from 'node:assert/strict'
import { fechaGuatemala } from '../src/reglasPrecios.js'
import {
  calcularCicloMensual, calcularVencimiento, estadoEnRecepcion, membresiaVigente
} from '../src/vigenciaMembresia.js'

const vencimiento = calcularVencimiento('2026-11-20', 'Mensual')
const cliente = { activo: true, vigente: true, vencimiento }

test('la ficha abierta cambia a vencida a las 00:00 en Guatemala', () => {
  assert.equal(vencimiento, '2026-12-20')
  for (const [hora, vigente] of [
    ['2026-12-20T05:59:59.999Z', true],
    ['2026-12-20T06:00:00.000Z', false],
    ['2026-12-20T14:00:00.000Z', false],
    ['2026-12-21T06:00:00.000Z', false]
  ]) {
    const hoy = fechaGuatemala(new Date(hora))
    assert.equal(membresiaVigente(vencimiento, hoy), vigente)
    assert.equal(estadoEnRecepcion(cliente, hoy), vigente ? 'vigente' : 'vencida')
  }
})

test('recepción respeta fichas inactivas, sin fecha o pendientes', () => {
  assert.equal(estadoEnRecepcion({ ...cliente, activo: false }, vencimiento), 'inactivo')
  assert.equal(estadoEnRecepcion({ ...cliente, vencimiento: null }, vencimiento), 'pendiente')
  assert.equal(estadoEnRecepcion({ ...cliente, vigente: false }, '2026-12-19'), 'pendiente')
})

test('renovar antes o el día del vencimiento mantiene el ciclo sin interrupción', () => {
  for (const fechaPago of ['2026-12-19', '2026-12-20']) {
    const ciclo = calcularCicloMensual({
      fechaPago, inicioAlternativo: fechaPago,
      anterior: { tipo: 'Mensual', fechaInicio: '2026-11-20', fechaFin: vencimiento }
    })
    assert.equal(ciclo.fechaInicio, vencimiento)
    assert.equal(ciclo.fechaFin, '2027-01-20')
    assert.equal(membresiaVigente(ciclo.fechaFin, vencimiento), true)
    assert.equal(membresiaVigente(ciclo.fechaFin, '2027-01-20'), false)
  }
})

test('se respetan los meses cortos y los 15 días de una nueva quincena', () => {
  assert.equal(calcularVencimiento('2027-01-31', 'Mensual'), '2027-02-28')
  const fin = calcularVencimiento('2026-12-20', 'Quincenal')
  assert.equal(fin, '2027-01-04')
  assert.equal(membresiaVigente(fin, '2027-01-03'), true)
  assert.equal(membresiaVigente(fin, fin), false)
})
