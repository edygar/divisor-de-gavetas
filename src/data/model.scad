scale_xy = panel_thickness / base_thickness;
skin = min(panel_thickness / 2, max(0.4, 0.2 * panel_thickness));
rib = max(0.8, 0.4 * panel_thickness);
border = max(1.2, 1.5 * rib);
core_depth = panel_thickness - 2 * skin;
profile_lift = max([for (p = tip_profile) abs(p[1])]) * scale_xy;

module wall(length, thickness, height) {
    translate([0, -thickness / 2, 0]) cube([length, thickness, height]);
}

module hex_ring(radius) {
    difference() {
        circle(r = radius, $fn = 6);
        circle(r = max(0.01, radius - rib), $fn = 6);
    }
}

module honeycomb_grid(length) {
    inside_height = panel_height - 2 * border;
    count = max(1, round(inside_height / (sqrt(3) * 6)));
    vertical_step = inside_height / count;
    radius = vertical_step / sqrt(3);
    horizontal_step = 1.5 * radius;
    intersection() {
        translate([border - 0.04, border - 0.04])
            square([length - 2 * border + 0.08, inside_height + 0.08]);
        offset(delta = 0.04) union() {
            for (column = [-1 : ceil(length / horizontal_step) + 2], row = [-1 : count + 2])
                translate([border + column * horizontal_step,
                    border + row * vertical_step + (column % 2 == 0 ? 0 : vertical_step / 2)])
                    hex_ring(radius);
        }
    }
}

module hollow_ribs(length, depth) {
    inside_length = length - 2 * border;
    amount = floor(inside_length / 16);
    if (amount > 0) for (index = [1 : amount])
        translate([border + index * inside_length / (amount + 1), -depth / 2, border - 0.04])
            cube([rib, depth, panel_height - 2 * border + 0.08]);
}

module wall_body(length) {
    if (panel_structure == "solid" || core_depth <= 0 ||
        min(length, panel_height) <= 2 * border + rib) {
        wall(length, panel_thickness, panel_height);
    } else {
        depth = core_depth + 0.08;
        translate([0, -(panel_thickness - skin) / 2, 0]) wall(length, skin, panel_height);
        translate([0, (panel_thickness - skin) / 2, 0]) wall(length, skin, panel_height);
        wall(length, panel_thickness, border);
        translate([0, 0, panel_height - border]) wall(length, panel_thickness, border);
        wall(border, panel_thickness, panel_height);
        translate([length - border, 0, 0]) wall(border, panel_thickness, panel_height);
        if (panel_structure == "honeycomb")
            translate([0, depth / 2, 0]) rotate([90, 0, 0])
                linear_extrude(depth) honeycomb_grid(length);
        else hollow_ribs(length, depth);
    }
}

module profile(points) {
    linear_extrude(panel_height) scale([scale_xy, scale_xy]) polygon(points);
}

module panel_shape(length, connected_start, connected_end) {
    begin = connected_start ? socket_inset * scale_xy : 0;
    end = length - (connected_end ? socket_inset * scale_xy : 0);
    tip = tip_depth * scale_xy;
    first = max(begin, begin + tip - 0.08);
    last = min(end, end - tip + 0.08);
    if (last > first) translate([first, 0, 0]) wall_body(last - first);
    translate([begin, 0, 0]) profile(tip_profile);
    translate([end, 0, 0]) rotate([0, 0, 180]) profile(tip_profile);
}

module engraving(label, x) {
    size = max(2, min(5, panel_height * 0.12));
    depth = min(0.30, panel_structure == "solid" ? 0.20 * panel_thickness : 0.55 * skin);
    multmatrix([[1,0,0,x], [0,0,1,-panel_thickness/2-0.01], [0,1,0,2], [0,0,0,1]])
        linear_extrude(depth + 0.02)
            text(label, size=size, halign="center", valign="bottom", font="Liberation Sans:style=Bold");
}

module panel_model(row) {
    angle = atan2(row[3] - row[1], row[2] - row[0]);
    translate([row[0], row[1], 0]) rotate([0, 0, angle]) difference() {
        panel_shape(row[4], row[5], row[6]);
        if (row[4] > 2) engraving(row[7], row[4] / 2);
    }
}

module clip_band(x, length, z, height) {
    if (length > 0 && height > 0)
        translate([x, 0, z]) wall(length, max(40, 4 * panel_thickness), height);
}

module panel_piece(length, first_connected, last_connected, start, end, index, count, label) {
    if (count == 1) panel_model([0, 0, length, 0, length, first_connected, last_connected, label]);
    else {
        first = index == 0;
        last = index == count - 1;
        left = start + (first ? 0 : joint_length);
        right = end - (last ? 0 : joint_length);
        band = panel_height / 3;
        clearance = max(0.12, connector_clearance);
        difference() {
            intersection() {
                panel_shape(length, first_connected, last_connected);
                union() {
                    clip_band(left - (first ? 1 : 0), right - left + (first ? 1 : 0) + (last ? 1 : 0), 0, panel_height);
                    if (!first)
                        clip_band(start - joint_length, 2 * joint_length, band + clearance / 2, max(0.01, band - clearance));
                    if (!last) {
                        upper = 2 * band + clearance / 2;
                        clip_band(end - joint_length, 2 * joint_length, 0, max(0.01, band - clearance / 2));
                        clip_band(end - joint_length, 2 * joint_length, upper, max(0.01, panel_height - upper));
                    }
                }
            }
            engraving(label, (start + end) / 2);
        }
    }
}

module connector_model(row) {
    translate([row[0], row[1], 0]) rotate([0, 0, row[3]])
        profile(row[2] == "L" ? l_profile : row[2] == "T" ? t_profile : x_profile);
}

module offset_model(row) {
    a = row[0];
    b = row[1];
    connector_model(a);
    connector_model(b);
    dx = b[0] - a[0];
    dy = b[1] - a[1];
    translate([a[0], a[1], 0]) rotate([0, 0, atan2(dy, dx)])
        wall(norm([dx, dy]), panel_thickness, panel_height);
}

module scene(mode) {
    raised = mode == "exploded";
    flat = mode == "flat";
    if (len(panels)) for (i = [0 : len(panels) - 1]) {
        p = panels[i];
        color([0.94, 0.95, 0.93])
            if (flat) panel_model([0, i * 12, p[4], i * 12, p[4], p[5], p[6], p[7]]);
            else translate([0, 0, raised ? (i % 3) * 22 : 0]) panel_model(p);
    }
    if (len(connectors)) for (i = [0 : len(connectors) - 1]) {
        c = connectors[i];
        color([0.10, 0.35, 0.27])
            if (flat) connector_model([(i % 8) * 30, -40 - floor(i / 8) * 30, c[2], c[3]]);
            else translate([0, 0, raised ? (i % 3 + 1) * 22 : 0]) connector_model(c);
    }
    if (len(offsets)) for (i = [0 : len(offsets) - 1]) {
        a = offsets[i][0];
        color([0.10, 0.35, 0.27])
            translate(flat ? [(i % 6) * 45 - a[0], -90 - floor(i / 6) * 40 - a[1], 0] :
                [0, 0, raised ? (i % 3 + 1) * 22 : 0]) offset_model(offsets[i]);
    }
}

if (render_mode == "assembly" || render_mode == "exploded" || render_mode == "flat") scene(render_mode);
else if (render_mode == "panel" && len(panels)) panel_model(panels[max(0, min(panel_index, len(panels) - 1))]);
else if (render_mode == "connector" && len(connectors)) connector_model(connectors[max(0, min(connector_index, len(connectors) - 1))]);
else if (render_mode == "offset") {
    if (len(offsets)) offset_model(offsets[max(0, min(offset_index, len(offsets) - 1))]);
    else echo("O projeto não tem conectores compostos.");
}
