import type * as THREE from 'three';

/** Looks up a shader uniform, failing loudly when the material lacks it. */
export function uni(mat: { uniforms: Record<string, THREE.IUniform> }, name: string): THREE.IUniform {
  const u = mat.uniforms[name];
  if (!u) throw new Error(`Missing uniform ${name}`);
  return u;
}

/** Typed access to an object-valued uniform (vectors, colours). */
export function uObj<T>(mat: { uniforms: Record<string, THREE.IUniform> }, name: string, type: new (...args: never[]) => T): T {
  const v: unknown = uni(mat, name).value;
  if (!(v instanceof type)) throw new Error(`Uniform ${name} has an unexpected type`);
  return v;
}
