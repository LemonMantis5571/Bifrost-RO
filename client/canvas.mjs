// What the client's own 2D canvases share.

/**
 * The drawing context of a canvas made for 2D pictures. The browser answers null only for a canvas that already
 * draws in another way (WebGL), which these never do.
 * @param {HTMLCanvasElement} canvas
 */
export const context2d = canvas => /** @type {CanvasRenderingContext2D} */ (canvas.getContext("2d"))
