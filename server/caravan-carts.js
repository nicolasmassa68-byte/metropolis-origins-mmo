// Véhicules utilitaires, montures et charges des convois.
export const CART_COST=Object.freeze({wood:55,stone:18});
export const CART_CAPACITY=150;
export const FOOT_CAPACITY=50;
export const MAX_CARTS=4;
export function caravanCapacity(hasCart){return hasCart?CART_CAPACITY:FOOT_CAPACITY}
export function cartTravelDuration(walkingMs,{horse=false,cart=false}={}){
 const factor=cart?.75:horse?.65:1;
 return Math.max(60000,Math.round(Number(walkingMs)*factor));
}
export function validCargo(amount,{cart=false,requested=false}={}){
 const value=Number(amount);
 return Number.isSafeInteger(value)&&value>=(requested?0:1)&&value<=caravanCapacity(cart);
}
