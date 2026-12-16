import 'package:flutter/material.dart';

class CardWidget extends StatelessWidget {
  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.all(16),
      color: Color(0xFF3B82F6),
      child: ElevatedButton(
        onPressed: () {},
        child: Text('Save'),
      ),
    );
  }
}
