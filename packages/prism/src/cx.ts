/**
 * Tracks property slots (`prism-0 -> "background-color"`, `":hover|background-color"`, `"@media ...|padding"`) so later classes reliably override earlier ones regardless of CSSOM insertion order.
 * @module Prism
 * */

import { classToSlot } from "./sheet.js"

/**
 *  Cx (classToSlot): Classic atomic CSS breaks when class A is inserted into the stylesheet after class B,
 *  causing A to override B even when we write class="A B".
 *
 *  classToSlot map: ("prism-0" -> "background-color", ":hover|background-color") solves the exact
 *  same problem Meta's stylex.props() solves, in ~20 lines of O(tokens) code.
 *
 */
export const cx = (...inputs: (string | false | null | undefined)[]): string => {
	const resolvedSlots = new Map<string, string>()
	const passthrough: string[] = []
	
	for(let i = 0; i < inputs.length; i++) {
		const chunk = inputs[i]
		if(!chunk) continue
		
		const tokens = chunk.split(" ")
		for(let j = 0; j < tokens.length; j++) {
			const cls = tokens[j]
			if(!cls) continue
			
			const slot = classToSlot.get(cls)
			if(slot) {
				resolvedSlots.set(slot, cls)
			}
			else {
				passthrough.push(cls)
			}
		}
	}
	
	return [...passthrough, ...resolvedSlots.values()].join(" ")
}
