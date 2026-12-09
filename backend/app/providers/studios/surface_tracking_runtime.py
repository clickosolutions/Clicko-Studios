"""Isolated OpenCV frame analysis for the chroma surface provider."""

import json
from pathlib import Path
import sys
from types import SimpleNamespace

import cv2 as cv
import numpy as np


def ordered_corners(points, np):
    p = np.asarray(points, dtype=float).reshape(4, 2)
    total, diagonal = p.sum(axis=1), p[:, 1]-p[:, 0]
    return np.array([p[np.argmin(total)], p[np.argmin(diagonal)], p[np.argmax(total)], p[np.argmax(diagonal)]])


def detect(frame, request):
    h, w = frame.shape[:2]
    x, y, width, height = request.search_area
    bounds = (round(x*w), round(y*h), min(w, round((x+width)*w)), min(h, round((y+height)*h)))
    left, top, right, bottom = bounds
    if right-left < 4 or bottom-top < 4:
        raise ValueError("scene_surface_search_area_invalid")
    hsv = cv.cvtColor(frame[top:bottom, left:right], cv.COLOR_RGB2HSV)
    hue = (40, 94) if request.key_color == "green" else (93, 138)
    key = cv.inRange(hsv, np.array([hue[0], 61, 57]), np.array([hue[1], 255, 255]))
    contours, _ = cv.findContours(key, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
    if not contours:
        raise ValueError("scene_surface_chroma_missing")
    contour = max(contours, key=cv.contourArea)
    area = cv.contourArea(contour)
    if area < max(36, (right-left)*(bottom-top)*.002):
        raise ValueError("scene_surface_chroma_missing")
    hull = cv.convexHull(contour)
    perimeter = cv.arcLength(hull, True)
    corners = None
    for epsilon in (.01, .014, .018, .022, .026, .03):
        polygon = cv.approxPolyDP(hull, perimeter*epsilon, True)
        if len(polygon) == 4:
            quad = ordered_corners(polygon, np)
            if len(np.unique(quad, axis=0)) == 4 and cv.contourArea(quad.astype(np.float32)) >= .9*area:
                corners = quad
                break
    if corners is None:
        corners = ordered_corners(cv.boxPoints(cv.minAreaRect(contour)), np)
    center = corners.mean(axis=0)
    corners = (center + (corners-center)*(1+request.padding) + [left, top])/[w, h]
    active = np.zeros_like(key)
    cv.drawContours(active, [contour], -1, 255, thickness=cv.FILLED)
    alpha = cv.bitwise_and(active, key)
    if request.edge_expand:
        side = 1+2*request.edge_expand
        alpha = cv.dilate(alpha, np.ones((side, side), np.uint8))
    frame_mask = np.zeros((h, w), np.uint8)
    frame_mask[top:bottom, left:right] = cv.GaussianBlur(alpha, (3, 3), .52)
    return corners, frame_mask


def analyze(directory, width, height, request):
    cv.setNumThreads(2)
    duration = request.duration_frames
    observations = []
    with (directory/"surface.rgb").open("rb") as frames, (directory/"surface.gray").open("wb") as matte:
        for _ in range(duration):
            pixels = np.frombuffer(frames.read(width*height*3), np.uint8).reshape(height, width, 3)
            corners, alpha = detect(pixels, request)
            observations.append(corners)
            matte.write(alpha.tobytes())
    smoothing = np.array([1, 3, 4, 3, 1]) / 12
    padded = np.pad(np.array(observations), ((2, 2), (0, 0), (0, 0)), mode="edge")
    return [
        np.round(np.sum(padded[i:i+5]*smoothing[:, None, None], axis=0), 6).tolist()
        for i in range(duration)
    ]


def main():
    directory = Path(sys.argv[1])
    parameters = json.loads((directory/"request.json").read_text(encoding="utf-8"))
    request = SimpleNamespace(**parameters["parameters"])
    try:
        result = {"corners": analyze(directory, parameters["width"], parameters["height"], request)}
    except ValueError as error:
        result = {"error": str(error)}
    (directory/"observations.json").write_text(json.dumps(result), encoding="utf-8")


if __name__ == "__main__":
    main()
