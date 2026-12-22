export function uniformly_distributed_points(numPoints, distance, rotateRadians = 0) {
    numPoints = Number(numPoints);
    const numericDistance = Number(distance);
    const symbolicDistance = typeof distance === 'string' && Number.isNaN(numericDistance);
    rotateRadians = Number(rotateRadians);

    if (numPoints === 1) {
        return [{ x: 0, y: 0 }];
    }

    const points = [];
    for (let i = 0; i < numPoints; i++) {
        const angle = (2 * Math.PI * i) / numPoints + rotateRadians;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        if (symbolicDistance) {
            points.push({
                x: symbolicCoordinate(cos, distance),
                y: symbolicCoordinate(sin, distance)
            });
        } else {
            let x = numericDistance * cos;
            let y = numericDistance * sin;
            if (Math.abs(x) < 1e-6) x = 0;
            if (Math.abs(y) < 1e-6) y = 0;
            points.push({ x, y });
        }
    }
    return points;
}

export function sinc(point, amplitude, frequency, phase = 0) {
    const { x, y } = point;
    return (
        `${amplitude} * sin( ${frequency} * 2 * pi * ` +
        `((x-(${x}))^2 + (y-(${y}))^2)^(1/2) + ${phase})` +
        `/ (${frequency} * 2 * pi *  ((x-(${x}))^2 + (y-(${y}))^2)^(1/2) + 1e-6)`
    );
}

export function sine(point, amplitude, frequency, phase = 0) {
    const { x, y } = point;
    return (
        `${amplitude} * sin( ${frequency} * 2 * pi * ` +
        `((x-(${x}))^2 + (y-(${y}))^2)^(1/2) + ${phase})`
    );
}

function waveAngle({ x, y }, frequency, phase) {
    return `${frequency} * 2 * pi * ((x-(${x}))^2 + (y-(${y}))^2)^(1/2) + ${phase}`;
}

const waveformExpressions = {
    sinc,
    sine,
    square(point, amplitude, frequency, phase) {
        const angle = waveAngle(point, frequency, phase);
        return `${amplitude} * (2 * largerEq(sin(${angle}), 0) - 1)`;
    },
    sawtooth(point, amplitude, frequency, phase) {
        const angle = waveAngle(point, frequency, phase);
        return `${amplitude} * (2 * mod((${angle}) / (2 * pi) + 0.5, 1) - 1)`;
    },
    triangle(point, amplitude, frequency, phase) {
        const angle = waveAngle(point, frequency, phase);
        return `${amplitude} * 2 / pi * asin(sin(${angle}))`;
    }
};

export const CYMATICS_WAVEFORMS = Object.keys(waveformExpressions);

function symbolicCoordinate(coordinate, distance) {
    if (Math.abs(coordinate) < Number.EPSILON * 8) return 0;
    if (coordinate === 1) return distance;
    if (coordinate === -1) return `-${distance}`;
    return `${coordinate}*${distance}`;
}

export function cymatics_equation_generator(
    numPoints,
    distance,
    amplitude,
    frequency,
    phase = 0,
    combineOperator = '+',
    rotateRadians = 0,
    waveform = 'sinc'
) {
    // The waveforms use cycles per coordinate unit and phase in radians.
    if (!Object.hasOwn(waveformExpressions, waveform)) {
        throw new Error(`Unknown waveform: ${waveform}.`);
    }
    const resonatorExpression = waveformExpressions[waveform];
    const resonatorPoints = uniformly_distributed_points(
        numPoints,
        distance,
        rotateRadians
    );

    const resonators = resonatorPoints.map((pt) =>
        resonatorExpression(pt, amplitude, frequency, phase)
    );

    let eqStr = resonators.join(` ${combineOperator} `);
    eqStr += ' = 0';
    return eqStr;
}
